#!/bin/zsh
# Moves VERSION, package.json and package-lock.json to one new version (decision 85).
#
#   scripts/bump-version.sh X.Y.Z [--root <dir>]
#
# Refuses a version that is not X.Y.Z, a --root that is not a git work tree, uncommitted changes to the version files and
# CHANGELOG.md, and an empty "## Unreleased" in CHANGELOG.md (slice 152a: it becomes the section of the new version; set
# CLAUNES_CHANGELOG_DATE=YYYY-MM-DD to fix its date).
# Writes nothing to git: it prints the commit and tag commands. --root exists for the tests (a scratch repo).
set -euo pipefail
SCRIPT_DIR=${0:a:h}
NEW=""
ROOT=$(cd "$(dirname "$0")/.." && pwd)

while [ $# -gt 0 ]; do
  case "$1" in
    --root) [ $# -ge 2 ] || { echo "--root needs a folder" >&2; exit 2 }; ROOT=$2; shift ;;
    -*) echo "unknown argument: $1" >&2; exit 2 ;;
    *) [ -z "$NEW" ] || { echo "only one version may be given" >&2; exit 2 }; NEW=$1 ;;
  esac
  shift
done

[[ "$NEW" =~ '^[0-9]+\.[0-9]+\.[0-9]+$' ]] || { echo "usage: scripts/bump-version.sh X.Y.Z [--root <dir>] (got '${NEW}')" >&2; exit 2; }
[ -d "$ROOT" ] || { echo "no such folder: $ROOT" >&2; exit 2; }
ROOT=${ROOT:a}

git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "refusing: $ROOT is not a git work tree" >&2; exit 1; }
DIRTY=$(git -C "$ROOT" status --porcelain -- VERSION package.json package-lock.json CHANGELOG.md)
[ -z "$DIRTY" ] || { echo "refusing: uncommitted changes to the version files:" >&2; echo "$DIRTY" >&2; exit 1; }

cd "$ROOT"
node "$SCRIPT_DIR/changelog-release.mjs" "$ROOT" "$NEW" "${CLAUNES_CHANGELOG_DATE:-$(date +%Y-%m-%d)}" || exit $?
npm version "$NEW" --no-git-tag-version >/dev/null
printf '%s\n' "$NEW" > VERSION

echo "version is now $NEW:"
echo "  VERSION            $(cat VERSION)"
echo "  package.json       $(node -p "require('./package.json').version")"
echo "  package-lock.json  $(node -p "require('./package-lock.json').version")"
echo "  CHANGELOG.md       Unreleased -> $NEW"
echo
echo "Next:"
echo "  git commit -am \"Release $NEW\""
echo "  git tag v$NEW"
echo "  git push origin main v$NEW   (push main and wait for its CI first; see the claunes-release skill)"
