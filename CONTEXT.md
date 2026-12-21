# ASDLC Starter

A template repository for bootstrapping an agentic SDLC harness into new projects, plus the tests that go with it.

## Language

### The harness

**Template**:
The files under `template/` that become a Target project's harness once deployed.
_Avoid_: starter, skeleton, scaffold

**Target project**:
A git repository the Template has been deployed into.
_Avoid_: target repo, consumer, downstream project

**Deploy**:
The one-time act of putting the Template into a Target project when the project is created.
_Avoid_: bootstrap, install, scaffold, instantiate

**Bootstrap**:
Setting up one machine to work in an existing Target project; repeated on every machine.
_Avoid_: deploy, setup, provision

**Update**:
Bringing a Target project's harness to a newer Template, by merging each Template file with the Target's own copy on a new branch; repeated whenever the Template moves.
_Avoid_: redeploy, upgrade, sync

**Deploy record**:
The file Deploy writes into a Target project, `.harness/deploy.json`, that names the Template commit the Target came from and the values Deploy substituted; an Update reads it and rewrites it.
_Avoid_: manifest, lockfile, provenance file

**Tracker**:
A Target project's beads issue database, shared through origin; Deploy creates it and Bootstrap hydrates it.
_Avoid_: task store, issue database, beads DB

### Testing

**Template test**:
The test that deploys the Template into a fresh Target project, validates the result, and has an agent do a small piece of work there.
_Avoid_: component test, e2e test, smoke test

**Canary**:
The Template test's first agent run: a bare headless prompt with no harness workflow, in a throwaway clone, that proves the agent can work in the Target project at all.
_Avoid_: smoke run, raw run

**Work run**:
The Template test's second agent run: the same small piece of work done through the harness's own issue-to-merge workflow.
_Avoid_: full run, harness run

**Skill evaluation**:
A paid run of the suite under `tests/skills/`: an agent works in a Deployed Target with the Template's skills loaded, and each case grades whether it followed one skill.
_Avoid_: skill test, eval run, benchmark

**Case**:
One Skill evaluation scenario: a prompt, the state its workspace starts in, and the graders that read what the agent did. A trigger case checks that a skill loads, a behaviour case that its rules hold, and a reply case what it does after the operator answers.
_Avoid_: eval, test case, scenario
