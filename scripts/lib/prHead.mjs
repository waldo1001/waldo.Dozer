// Slice 251a (decisions 2660, 2661): the wait for the head of a PR right after a push, shared by `bump-reread.mjs mark` and
// `fix-merge.mjs mark`. It reads through the two functions it is given: no files and no processes of its own.

/** Decision 2660: the reads of the PR head after the first one, 5 s apart, so 60 s. */
export const READS = 12

export function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** The head really is another commit than the one asked for. */
export class HeadMoved extends Error {}

/**
 * The commit the branch is at on GitHub, or 'no such branch' for the refusal. `git` runs git in the checkout. A git that cannot read
 * `origin` throws, so `mark` exits 1 and can be run again: `HeadMoved` would say the head moved, which voids the review.
 */
export function branchHead(git, name) {
  const ref = `refs/heads/${name}`
  const found = git(['ls-remote', 'origin', ref]).split('\n').map((l) => l.split('\t')).find(([, at]) => at === ref)
  return found ? found[0] : 'no such branch'
}

/**
 * The PR once its head is `sha`; `read()` gives the PR now, with `headRefName` and `headRefOid`. Right after a push GitHub can still
 * answer the old head, so this waits, but only when the branch itself is already at `sha` (decision 2661): any other difference is a
 * head that really moved. `script` is the prefix of the waiting line.
 */
export function waitForHead({ script, sha, read, git, pauseMs }) {
  let pr = read()
  if (pr.headRefOid === sha) return pr
  const branch = branchHead(git, pr.headRefName)
  if (branch !== sha) throw new HeadMoved(`${sha} is not the PR head (${pr.headRefOid}) and not the branch head (${branch})`)
  for (let n = 1; n <= READS; n++) {
    console.error(`${script}: waiting for GitHub: the PR head is still ${pr.headRefOid.slice(0, 7)}, the branch is ${sha.slice(0, 7)} (${n}/${READS})`)
    sleep(pauseMs)
    pr = read()
    if (pr.headRefOid === sha) return pr
  }
  throw new HeadMoved(`${sha} is not the PR head (${pr.headRefOid}) after 60 s; GitHub has the branch at ${sha}`)
}
