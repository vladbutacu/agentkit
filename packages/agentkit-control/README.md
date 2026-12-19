# Agentkit Control

Set up the local desktop dashboard for managing Agentkit across your coding tools. Control runs as a per-user service, opens in your browser and keeps telemetry on your computer.

Install a supported Node.js version and run:

```sh
npx @vladbutacu/agentkit-control
```

Setup downloads and verifies the official `agentkit.tar.gz` release on first install, installs it in `~/.agentkit` by default, and asks before registering the login service. Open **Agentkit Control** from your operating system shortcut afterward.

Use npm for installation and [Control for updates](https://github.com/VladButacu/agentkit#update-and-uninstall). Setup leaves Git checkouts untouched. Use `--install-dir <directory>` to choose an unused permanent directory. See [the installation guide](https://github.com/VladButacu/agentkit#install) for supported tools and assisted setup.
