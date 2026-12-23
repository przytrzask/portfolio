# An agent that drafts my shipped log from public GitHub activity, and never publishes without me

**Code:** [github.com/przytrzask/pi-shipped](https://github.com/przytrzask/pi-shipped) · **Skills proven:** TypeScript, AI agents, LLM orchestration, SQLite, GitHub API, Effect Schema, CLI development, Prompt-injection defense, Automated testing

## The story

### Context

A portfolio's shipped log goes stale the week you stop curating it by hand. pi-shipped collects what I actually shipped on GitHub every day, has a model turn it into evidence-backed drafts, and puts them in front of me for review. Approved entries arrive on this site as a normal pull request, so the log stays current without ever publishing something I haven't read.

### My role and constraints

I designed and built it alone, as a local TypeScript CLI and a Pi extension on Pi Durable, with state in SQLite. Constraints:

- **Public work only.** It reads my public, non-fork repos and my merged pull requests to other people's public repos, and never requests private repositories, raw patches or checkout source; only titles, truncated descriptions, filenames and line counts reach the model.
- **A human approves every entry.** The daily scheduler can draft but cannot approve, and approval opens a pull request; it never merges or deploys.
- **The model has no tools.** It returns text; the program checks it.

### Key decisions

1. **Bind every claim to evidence the program controls.** The model refers to sources by index; the program attaches the real GitHub dates and proof URLs, and rejects output that does not cover the sources exactly, adds links, or spans several lines. A draft can't invent a link.
2. **Durable, idempotent sweeps.** Each repository prompt has its own durable SQLite session and a stable request ID, so an interrupted sweep reuses its work, already-processed URLs never trigger a model call, and a dry run or a failure rolls back the whole batch.
3. **Review where I already work.** The `/shipped` screen in Pi lists drafts with approve, reject, edit and open-evidence keys. My last 20 decisions, with before-and-after wording, go back to the model as editorial examples, so drafts converge on how I write.
4. **Publish like a contributor.** Approval builds the weekly entry in a detached worktree from `origin/main`, runs the portfolio's install, checks, tests and hooks, then pushes a branch and opens a PR. A retry after a failed push or PR creation never pushes twice, and conflicting entries stop publication.

### What went wrong

The first approved entry went all the way through: drafted, reviewed, published as a pull request, merged. It still didn't appear on the site. The pipeline ended at the merge, and the site only went live when I deployed it by hand, so an approved entry could sit on `main` unseen. I added a deploy job to the portfolio's CI that ships the tested `main` commit to Cloudflare after the checks pass, so a merge is now the last manual step.

### Result

It runs daily at 22\:00 on my Mac. Its first approved entries are on the [shipped log](https://trzasq.me/shipped), merged through a normal pull request and deployed by CI.

## The evidence

- Tests: 24 tests covering public-only collection, rejection of injected links and multiline Markdown, full-batch rollback, resumable evidence, weekly grouping across a year boundary, and a publisher that cleans up without pushing when checks fail.
- [README](https://github.com/przytrzask/pi-shipped#readme): data handling, recovery and scheduling.
