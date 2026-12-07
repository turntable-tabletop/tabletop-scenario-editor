# Tabletop Scenario Editor

A solo combat sandbox for fifth-edition tabletop rules. Build a character, put it on a grid
map against computer-controlled creatures, and play the fight out with the rules automated:
attacks, saving throws, spells, conditions, movement, cover and more.

It runs entirely in your browser: open `index.html` (or the hosted page). There is no server
and no account; characters, maps and encounters are saved in your browser's storage.

## What's in it

Everything comes from the System Reference Document 5.2.1 (SRD 5.2.1): the 12 SRD classes
with their SRD subclass, the SRD species, backgrounds and feats, the SRD spells, equipment
and magic items, and the SRD creatures. See `NOTICE.md` for the licence of that material.

Compatible with fifth edition. Not made, approved or endorsed by Wizards of the Coast.

## Hosting

The site is plain static files. `wrangler.jsonc` publishes them as a Cloudflare Worker with
static assets (`npx wrangler deploy`); any static host works the same way.

This repository is generated from a private working copy by a build script. Please report
problems as issues rather than pull requests against generated files.
