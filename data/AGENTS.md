# Data Notes for Agents

Each dashboard keeps its data in its own folder: `data/growth-path/` and `data/valuation/`. Read that folder's `AGENTS.md` before changing its files. Do not share files between dashboards; if two dashboards need the same series, each fetches and stores its own copy.

Inside a dashboard folder, `sources/` holds provider-normalized snapshots kept for provenance and rebuilds, and `canonical/` holds the files the app and scripts read. Never edit an older snapshot; add a new dated file instead.
