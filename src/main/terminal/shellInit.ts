import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { renameWithRetry } from '../platform/renameRetry'
import { LOCAL_ENV_NAMES } from '../local/env'
import { SCRUBBED_ENV_NAMES, SCRUBBED_ENV_PREFIXES } from '../profiles/env'

/**
 * Slice 24a, B4 (decision 95, P5). The shell starts with these files: they load the user's own rc files first and then put the
 * account back (`CLAUDE_CONFIG_DIR`, no credentials) after the rc files and before every prompt. They hold no secret and no
 * account path: the dir comes from `CLAUNES_CONFIG_DIR` at run time.
 */

const HEADER = '# Claunes Agents terminal (decision 95). Generated; do not edit.'
const UNSET_NAMES = SCRUBBED_ENV_NAMES.join(' ')
// Prefixes other than CLAUDE_CONFIG_DIR (that one is re-asserted, not removed).
const PREFIXES = SCRUBBED_ENV_PREFIXES.filter((prefix) => prefix !== 'CLAUDE_CONFIG_DIR')
const ZSH_PREFIX_NAMES = PREFIXES.map((prefix) => '${(k)parameters[(I)' + prefix + '*]}').join(' ')
const BASH_PREFIX_NAMES = PREFIXES.map((prefix) => `$(compgen -v ${prefix})`).join(' ')
/**
 * Slice 68 (P9, decisions 95 and 624): a Codex terminal puts its account back the same way, from `CLAUNES_CODEX_HOME`: OPENAI_* and every
 * CODEX_* except CODEX_HOME go, and CODEX_HOME is the account's again. Claude terminals have no CLAUNES_CODEX_HOME and run none of it.
 */
const CODEX_NO_CLAUDE = 'This terminal belongs to a Codex session; claude does not run here.'
/**
 * Slice 74b (P7, decisions 697 and 753): a Copilot terminal puts its account back from `CLAUNES_COPILOT_HOME` and `CLAUNES_COPILOT_BIN` (both
 * read-only): COPILOT_HOME is the account's again, the gh stand-in folder is first on PATH again, and a GitHub token an rc file exported is gone.
 * `claude` runs nothing there, as in a Codex terminal. Claude and Codex terminals have neither name and run none of it.
 */
const COPILOT_NO_CLAUDE = 'This terminal belongs to a Copilot session; claude does not run here.'
const GITHUB_TOKEN_NAMES = 'GH_TOKEN GITHUB_TOKEN GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN COPILOT_GITHUB_TOKEN'
/** Decision 696 (decisions 65 and 95): `claude` runs nothing in a Codex terminal. An rc alias is removed and the function put back each time. */
// Never `unalias claude 2>&-`: with no alias the error goes to a closed stderr and an interactive zsh prints "write error" after every command.
const ZSH_CLAUDE_BLOCK = [
  '    (( ${+aliases[claude]} )) && unalias claude',
  `    function claude { printf '%s\\n' '${CODEX_NO_CLAUDE}' >&2; return 1; }`
]
const BASH_CLAUDE_BLOCK = [
  '    case "$(alias claude 2>&1)" in alias\\ *) unalias claude ;; esac', // bash 3.2 has no BASH_ALIASES; the text of `alias` says whether there is one
  `    function claude { printf '%s\\n' '${CODEX_NO_CLAUDE}' >&2; return 1; }`
]
const ZSH_CODEX_ENFORCE = [
  '  if [[ -n "$CLAUNES_CODEX_HOME" ]]; then',
  '    export CODEX_HOME="$CLAUNES_CODEX_HOME"',
  '    export CLAUDE_CONFIG_DIR="$CLAUNES_CODEX_NO_CLAUDE_DIR" # decision 697: from the env, the init files hold no path',
  '    local _claunes_c',
  '    for _claunes_c in ${(k)parameters[(I)OPENAI_*]} ${(k)parameters[(I)CODEX_*]}; do [[ "$_claunes_c" == CODEX_HOME ]] || unset "$_claunes_c"; done',
  ...ZSH_CLAUDE_BLOCK,
  '  fi'
]
const BASH_CODEX_ENFORCE = [
  '  if [ -n "$CLAUNES_CODEX_HOME" ]; then',
  '    export CODEX_HOME="$CLAUNES_CODEX_HOME"',
  '    export CLAUDE_CONFIG_DIR="$CLAUNES_CODEX_NO_CLAUDE_DIR" # decision 697: from the env, the init files hold no path',
  '    local _claunes_c',
  '    for _claunes_c in $(compgen -v OPENAI_) $(compgen -v CODEX_); do [ "$_claunes_c" = CODEX_HOME ] || unset "$_claunes_c"; done',
  ...BASH_CLAUDE_BLOCK,
  '  fi'
]
const zshCopilotClaude = [
  '    (( ${+aliases[claude]} )) && unalias claude',
  `    function claude { printf '%s\\n' '${COPILOT_NO_CLAUDE}' >&2; return 1; }`
]
const bashCopilotClaude = [
  '    case "$(alias claude 2>&1)" in alias\\ *) unalias claude ;; esac',
  `    function claude { printf '%s\\n' '${COPILOT_NO_CLAUDE}' >&2; return 1; }`
]
const ZSH_COPILOT_ENFORCE = [
  '  if [[ -n "$CLAUNES_COPILOT_HOME" ]]; then',
  '    export COPILOT_HOME="$CLAUNES_COPILOT_HOME"',
  '    export CLAUDE_CONFIG_DIR="$CLAUNES_COPILOT_NO_CLAUDE_DIR" # decision 697: from the env, the init files hold no path',
  '    [[ "${PATH%%:*}" == "$CLAUNES_COPILOT_BIN" ]] || export PATH="$CLAUNES_COPILOT_BIN:$PATH" # decision 753: the gh stand-in always wins',
  `    unset ${GITHUB_TOKEN_NAMES}`,
  ...zshCopilotClaude,
  '  fi'
]
const BASH_COPILOT_ENFORCE = [
  '  if [ -n "$CLAUNES_COPILOT_HOME" ]; then',
  '    export COPILOT_HOME="$CLAUNES_COPILOT_HOME"',
  '    export CLAUDE_CONFIG_DIR="$CLAUNES_COPILOT_NO_CLAUDE_DIR" # decision 697: from the env, the init files hold no path',
  '    [ "${PATH%%:*}" = "$CLAUNES_COPILOT_BIN" ] || export PATH="$CLAUNES_COPILOT_BIN:$PATH" # decision 753: the gh stand-in always wins',
  `    unset ${GITHUB_TOKEN_NAMES}`,
  ...bashCopilotClaude,
  '  fi'
]
/**
 * Slice 186b (B7.6, P16): the terminal of a local model session carries the endpoint as CLAUNES_LOCAL_<NAME> (the unset above would remove the
 * names themselves); after the unset lines each one is exported back under its real name. A Claude terminal has none of them and runs none of it.
 * The init holds the names only, never a value.
 */
const LOCAL_ENFORCE = LOCAL_ENV_NAMES.map((name) => `  [[ -n "$CLAUNES_LOCAL_${name}" ]] && export ${name}="$CLAUNES_LOCAL_${name}"`)
const MARKER_PRINTF = `printf '\\033]6973;claunes-prompt\\007'`
/** Slice 94 (B2): the exit status of the last command, printed just before the prompt marker. `_claunes_status` runs first of all the hooks. */
const STATUS_PRINTF = `printf '\\033]6973;claunes-status;%s\\007' "\${_claunes_rc:-0}"`
// `_claunes_status` returns the status again: a user hook after it (starship, liquidprompt) still sees the last command's `$?`.
const STATUS_AND_PROMPT = ['_claunes_status() { _claunes_rc=$?; return $_claunes_rc; }', `_claunes_prompt() { ${STATUS_PRINTF}; ${MARKER_PRINTF}; }`]

/** Loads the user's file of the same name with the user's ZDOTDIR, then moves ZDOTDIR back to the Claunes dir. */
const zshChain = (file: string): string =>
  ['ZDOTDIR="$_claunes_user"', `[[ -r "$ZDOTDIR/${file}" ]] && source "$ZDOTDIR/${file}"`, '_claunes_user="$ZDOTDIR"', 'ZDOTDIR="$_claunes_init"'].join('\n')

const zshEnforce = [
  '_claunes_enforce() {',
  // Slice 68: a Codex terminal has no CLAUNES_CONFIG_DIR, so there is no Claude account to put back (and none may be set).
  '  if [[ -n "$CLAUNES_CONFIG_DIR" ]]; then export CLAUDE_CONFIG_DIR="$CLAUNES_CONFIG_DIR"; else unset CLAUDE_CONFIG_DIR; fi',
  `  unset ${UNSET_NAMES}`,
  '  local _claunes_v',
  `  for _claunes_v in ${ZSH_PREFIX_NAMES}; do unset "$_claunes_v"; done`,
  ...LOCAL_ENFORCE,
  ...ZSH_CODEX_ENFORCE,
  ...ZSH_COPILOT_ENFORCE,
  '}',
  ...STATUS_AND_PROMPT
].join('\n')

const bashEnforce = [
  '_claunes_enforce() {',
  // Slice 68: a Codex terminal has no CLAUNES_CONFIG_DIR, so there is no Claude account to put back (and none may be set).
  '  if [[ -n "$CLAUNES_CONFIG_DIR" ]]; then export CLAUDE_CONFIG_DIR="$CLAUNES_CONFIG_DIR"; else unset CLAUDE_CONFIG_DIR; fi',
  `  unset ${UNSET_NAMES}`,
  '  local _claunes_v',
  `  for _claunes_v in ${BASH_PREFIX_NAMES}; do unset "$_claunes_v"; done`,
  ...LOCAL_ENFORCE,
  ...BASH_CODEX_ENFORCE,
  ...BASH_COPILOT_ENFORCE,
  '}',
  ...STATUS_AND_PROMPT
].join('\n')

export interface ShellInitOptions {
  /**
   * A test copy (CLAUNES_TEST_COPY=1) must not write the user's real shell history: HISTFILE=/dev/null and SAVEHIST=0 are set after
   * the user's own rc files (zsh: end of .zshrc and again in .zlogin, bash: after the user's bashrc), so nothing they set wins.
   */
  noHistory?: boolean
}

const ZSH_NO_HISTORY = ['HISTFILE=/dev/null', 'SAVEHIST=0']
const BASH_NO_HISTORY = ['HISTFILE=/dev/null']

/** Relative path -> content. */
export function shellInitFiles(options: ShellInitOptions = {}): Record<string, string> {
  const noHistory = options.noHistory === true
  const zshenv = [
    HEADER,
    'typeset -rx CLAUNES_CONFIG_DIR',
    '[[ -n "$CLAUNES_CODEX_HOME" ]] && typeset -rx CLAUNES_CODEX_HOME', // a Codex terminal only (slice 68)
    '[[ -n "$CLAUNES_CODEX_NO_CLAUDE_DIR" ]] && typeset -rx CLAUNES_CODEX_NO_CLAUDE_DIR', // a Codex terminal only (decision 697)
    '[[ -n "$CLAUNES_COPILOT_HOME" ]] && typeset -rx CLAUNES_COPILOT_HOME', // a Copilot terminal only (slice 74b)
    '[[ -n "$CLAUNES_COPILOT_BIN" ]] && typeset -rx CLAUNES_COPILOT_BIN',
    '[[ -n "$CLAUNES_COPILOT_NO_CLAUDE_DIR" ]] && typeset -rx CLAUNES_COPILOT_NO_CLAUDE_DIR',
    ...LOCAL_ENV_NAMES.map((name) => `[[ -n "$CLAUNES_LOCAL_${name}" ]] && typeset -rx CLAUNES_LOCAL_${name}`), // a local model terminal only (slice 186b)
    '_claunes_init="$ZDOTDIR"',
    'ZDOTDIR="$HOME"',
    '[[ -r "$ZDOTDIR/.zshenv" ]] && source "$ZDOTDIR/.zshenv"',
    '_claunes_user="$ZDOTDIR"',
    'ZDOTDIR="$_claunes_init"'
  ].join('\n')
  const zprofile = [HEADER, zshChain('.zprofile')].join('\n')
  const zshrc = [
    HEADER,
    // macOS /etc/zshrc (read before this file) sets HISTFILE from ZDOTDIR, which is the Claunes init dir here: that folder must hold
    // no shell content (P9). Put the history where the user's own terminal keeps it; a HISTFILE the user's rc sets later still wins.
    '[[ "$HISTFILE" == "$_claunes_init/.zsh_history" ]] && HISTFILE="$_claunes_user/.zsh_history"',
    zshChain('.zshrc'),
    ...(noHistory ? ZSH_NO_HISTORY : []),
    zshEnforce,
    'precmd_functions+=(_claunes_enforce _claunes_prompt)',
    'precmd_functions=(_claunes_status ${precmd_functions:#_claunes_status})',
    '_claunes_enforce'
  ].join('\n')
  const zlogin = [
    HEADER,
    zshChain('.zlogin'),
    ...(noHistory ? ZSH_NO_HISTORY : []),
    // The user's value for the rest of the session; the hooks go to the end again in case the user's .zlogin added one.
    'ZDOTDIR="$_claunes_user"',
    'if (( $+functions[_claunes_enforce] )); then',
    '  precmd_functions=(${precmd_functions:#_claunes_enforce})',
    '  precmd_functions=(${precmd_functions:#_claunes_prompt})',
    '  precmd_functions+=(_claunes_enforce _claunes_prompt)',
    '  precmd_functions=(_claunes_status ${precmd_functions:#_claunes_status})',
    '  _claunes_enforce',
    'fi'
  ].join('\n')
  const bashrc = [
    HEADER,
    '[ -r /etc/profile ] && . /etc/profile',
    'if [ -r "$HOME/.bash_profile" ]; then . "$HOME/.bash_profile"',
    'elif [ -r "$HOME/.bash_login" ]; then . "$HOME/.bash_login"',
    'elif [ -r "$HOME/.profile" ]; then . "$HOME/.profile"',
    'fi',
    ...(noHistory ? BASH_NO_HISTORY : []),
    'readonly CLAUNES_CONFIG_DIR',
    '[ -n "$CLAUNES_CODEX_HOME" ] && readonly CLAUNES_CODEX_HOME', // a Codex terminal only (slice 68)
    '[ -n "$CLAUNES_CODEX_NO_CLAUDE_DIR" ] && readonly CLAUNES_CODEX_NO_CLAUDE_DIR', // a Codex terminal only (decision 697)
    '[ -n "$CLAUNES_COPILOT_HOME" ] && readonly CLAUNES_COPILOT_HOME', // a Copilot terminal only (slice 74b)
    '[ -n "$CLAUNES_COPILOT_BIN" ] && readonly CLAUNES_COPILOT_BIN',
    '[ -n "$CLAUNES_COPILOT_NO_CLAUDE_DIR" ] && readonly CLAUNES_COPILOT_NO_CLAUDE_DIR',
    ...LOCAL_ENV_NAMES.map((name) => `[ -n "$CLAUNES_LOCAL_${name}" ] && readonly CLAUNES_LOCAL_${name}`), // a local model terminal only (slice 186b)
    bashEnforce,
    // Claunes last: a user hook (direnv's _direnv_hook) runs first, so its exports are undone before the prompt.
    'PROMPT_COMMAND="_claunes_status;${PROMPT_COMMAND:+$PROMPT_COMMAND;}_claunes_enforce;_claunes_prompt"',
    '_claunes_enforce'
  ].join('\n')
  return {
    'zsh/.zshenv': zshenv + '\n',
    'zsh/.zprofile': zprofile + '\n',
    'zsh/.zshrc': zshrc + '\n',
    'zsh/.zlogin': zlogin + '\n',
    'bash/bashrc': bashrc + '\n'
  }
}

/** Writes the init files (dirs 0700, files 0600, temp file then rename). Overwrites; deletes nothing. */
export function writeShellInit(initDir: string, options: ShellInitOptions = {}): void {
  for (const dir of [initDir, join(initDir, 'zsh'), join(initDir, 'bash')]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
  }
  for (const [relative, content] of Object.entries(shellInitFiles(options))) {
    const target = join(initDir, relative)
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
    const temp = `${target}.tmp-${process.pid}`
    writeFileSync(temp, content, { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameWithRetry(temp, target)
  }
}
