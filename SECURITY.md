# Security

## What to expect

The app has **no login**. Anyone who can open its address can see and change everything, so it's only safe on the computer it runs on or inside a private network such as Tailscale. The README's "Keeping it private" section explains how to set that up. That it has no login isn't a vulnerability, but a way to reach it, or change its data, from outside that network is.

What it does protect against:

- It listens on `127.0.0.1` unless you change `HOST`.
- Browsers can't be used to change its data from another website: changes that come from other sites are refused.

Your Google access and everything else it stores are in the data folder, unencrypted. Protect that folder and its backups like any other private file.

## Reporting a problem

Please don't open a public issue. Use **Security → Report a vulnerability** on this repository's GitHub page, and say what you found and how to reproduce it. This is a spare-time project, so a reply may take a few days. Fixes go into the latest version only.
