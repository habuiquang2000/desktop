# Working on GitHub Desktop

Follow the repository's [contribution guidance](.github/CONTRIBUTING.md)
and [development instructions](.github/copilot-instructions.md).
These instructions supplement those guides; they do not change contribution
eligibility or merge requirements.

## Preparing team-authored pull requests

Before preparing or updating a team-authored PR, use the
[prepare-team-pr skill](.agents/skills/prepare-team-pr/SKILL.md).
Follow its authorization checks, evidence collection, review assessment,
and ownership requirements.

Read the current [PR template](.github/pull_request_template.md).
Preserve its sections and generate or update the skill's
`Team-authored review` section in the PR body, not in the template.

## Build, Debug, and Verify

Always build, debug, and test end-to-end against the production build until the implementation genuinely works before declaring completion:

- Run the full production build (including packaging the executable/installer) and fix any compilation, bundling, packaging, or memory configuration issues rather than skipping or reporting partial success.
- Debug runtime, layout, or interaction failures directly against the running packaged production application (executable) and E2E harness, not only dev builds or static checks.
- Run all relevant unit, lint, and production E2E tests after the final edit and confirm every check passes.
