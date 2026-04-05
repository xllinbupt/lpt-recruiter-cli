# lpt-recruiter-cli

`lpt-recruiter-cli` is a self-contained Codex skill for recruiter-side Liepin workflows on `lpt.liepin.com`.

It is intended for agents that need to:

- search recruiter resumes
- inspect candidate details
- read recruiter-side chat threads
- prepare or send recruiter IM messages
- list recruiter jobs and inspect job details

## What Is Included

- `SKILL.md`
- `agents/openai.yaml`
- `references/`
- `scripts/`
- `tools/`

The distributable package intentionally excludes the nested `.git/` directory.

## Install On Another Agent

1. Copy or extract the packaged folder into the target agent's skills directory.
2. Keep the folder name as `lpt-recruiter-cli`.
3. Make sure the target environment can read the files inside the skill directory.

Example:

```bash
mkdir -p "$CODEX_HOME/skills"
tar -xzf lpt-recruiter-cli-skill-2026-04-05.tar.gz -C "$CODEX_HOME/skills"
```

After extraction, the expected path is:

```bash
$CODEX_HOME/skills/lpt-recruiter-cli
```

## Install From GitHub

If the target agent can access GitHub directly, it can also clone the repository and place the folder into its skills directory:

```bash
git clone https://github.com/xllinbupt/lpt-recruiter-cli.git "$CODEX_HOME/skills/lpt-recruiter-cli"
```

Or update an existing local copy:

```bash
git -C "$CODEX_HOME/skills/lpt-recruiter-cli" pull
```

## Runtime Requirements

The skill still depends on the target machine having:

- `bb-browser`
- `node`
- a controllable Chrome session
- an already logged-in recruiter session at `https://lpt.liepin.com`

Without those prerequisites, the skill can be installed but cannot execute live recruiter workflows successfully.

## Quick Verification

Run these commands on the target machine:

```bash
which bb-browser
which node
bb-browser tab
```

Then invoke the skill from the agent and ask it to use `lpt-recruiter-cli`.

## Repackage

To create a fresh distributable archive from this skill directory:

```bash
bash tools/package_skill.sh
```
