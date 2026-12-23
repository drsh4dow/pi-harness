# pi-harness

> [!WARNING]
> This is my personal agent setup, tested only on Linux. You're welcome to fork it, study it, or use it as your own. I make changes to suit my workflow, so expect breaking changes without notice. I don't guarantee compatibility, support, or timely updates.

My configuration for the [Pi coding agent](https://github.com/earendil-works/pi), with custom extensions, multi-agent workflows and panels for [Herdr](https://herdr.dev/).

## What's inside

- [System instructions](agent/SYSTEM.md) define how agents work, make decisions and delegate tasks.
- [Skills](agent/skills) provide specialized instructions for specific tasks.
- [Principles](agent/principles) guide engineering decisions.
- [Playbooks](agent/playbooks) define workflows for common tasks, from fixing bugs to shipping pull requests.
- [Herdr panels](herdr) show running workers, loaded skills, task progress and session costs.

## Getting started

The full setup requires Linux with systemd, [Bun](https://bun.sh/), [Pi](https://github.com/earendil-works/pi) and [Herdr](https://herdr.dev/).

If you're interested in a particular skill or workflow, you can take it without adopting the entire setup.

> [!IMPORTANT]
> Review [settings.json](agent/settings.json) and [SYSTEM.md](agent/SYSTEM.md) before using this configuration. Projects are trusted by default, and agents can perform local operations without confirmation. Back up your existing `~/.pi` directory before replacing it.

## License

[MIT](LICENSE)
