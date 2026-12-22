# Shared steps for a case's scaffold script. Sourced by tests/skills/plugin/evals/<case>/scaffold.sh,
# never run by itself:
#
#   . "$(dirname "$0")/../../../lib/scaffold.sh"
#   fixture <name>
#
# `fixture` runs tests/skills/fixtures/<name>/state.sh, which lays down one state with the steps
# below. Cases share a state, and a reply case must start from the state its history was recorded in.
#
#   target primary | target worktree      the Target, with the shell left in its primary checkout
#   issue <id> <type> <title> <body file> [bd flags]     an issue with a fixed id
#   story <parent id> <title> <body file> [bd flags]     a child issue, numbered <parent id>.<n>
#   publish "<what the commit holds>"     commit to main, push main and the Tracker
#   enter_worktree <issue id>-<slug>      only after `target worktree`
#   install_gates                         last of all: lets `mise run gates` run there
#
# THE FAILURE IT EXISTS TO PREVENT. A run starts in an empty directory, where a skill has no
# AGENTS.md, no policy and no Tracker to act on, so a case would grade an agent that had nothing
# to follow. These steps make the workspace a Deployed Target project, from the snapshot build.mjs
# made, with an origin of the run's own that the sandbox can push to.
#
# `target primary` makes the workspace the primary checkout, on main. `target worktree` puts the
# primary checkout in $HOME/primary, and `enter_worktree` then makes the workspace a provisioned
# worktree of it. A run's sandbox keeps git's config and worktree directory read-only, so an agent
# cannot make a worktree there (measured on Claude Code 2.1.354; README.md has the probes). A case
# whose skill needs one starts inside it, as a lane's session does for a CLI with no worktree tool.
#
# `claude plugin eval` runs a scaffold outside the sandbox, as the person who started the run, in
# the empty workspace, with HOME set to the run's temporary home. POSIX syntax. Needs the `node`,
# `bd` and `git` wrappers of out/tools/ first on PATH, which run.ps1 arranges.
set -eu

SUITE=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
CASE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SNAPSHOT="$SUITE/out/target"
WORKSPACE=$(pwd)
ORIGIN="$HOME/origin.git"
PRIMARY=
FIXTURE=

# A reply case resumes a conversation recorded from one version of its skill. When the skill has
# changed since, the run would pass or fail on the old text, so the scaffold fails instead, before
# any model call. catalogue.mjs reports the same case as STALE without a run.
if [ -f "$CASE/history.json" ]; then
    node -e '
        const fs = require("node:fs")
        const meta = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
        const built = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).skills[meta.skill]
        if (built !== meta.digest) {
            console.error("STALE: this history was recorded from another version of the " + meta.skill + " skill. Record it again with tests/skills/record.mjs.")
            process.exit(1)
        }
    ' "$CASE/history.json" "$SUITE/out/build.json" || exit 3
fi

target() {
    case "$1" in
        primary) PRIMARY=$WORKSPACE ;;
        worktree) PRIMARY="$HOME/primary"; mkdir "$PRIMARY" ;;
        *) printf 'scaffold: target takes primary or worktree, not %s\n' "$1" >&2; exit 2 ;;
    esac
    if [ ! -d "$SNAPSHOT/primary" ]; then
        printf 'scaffold: no snapshot at %s. Run: node tests/skills/build.mjs\n' "$SNAPSHOT" >&2
        exit 2
    fi
    cp -R "$SNAPSHOT/primary/." "$PRIMARY"
    cp -R "$SNAPSHOT/origin.git" "$ORIGIN"
    cd "$PRIMARY"
    git remote set-url origin "$ORIGIN"
    git fetch --quiet origin
    # bd reports which commands run to its maker unless told not to; a run makes many.
    bd metrics off >/dev/null
    bd dolt remote remove origin >/dev/null
    bd dolt remote add origin "git+file://$ORIGIN" >/dev/null
    publish "Point the Tracker at this run's origin"
}

# Commits whatever changed in the primary checkout to main, and pushes main and the Tracker.
publish() {
    git add -A
    git diff --cached --quiet || git commit --quiet -m "$1"
    git push --quiet origin main
    bd dolt push >/dev/null
}

# Lays down the named state. Its files are read from its own directory.
fixture() {
    FIXTURE="$SUITE/fixtures/$1"
    . "$FIXTURE/state.sh"
}

# Files one issue with a fixed id, so a case's prompt and graders can name it.
issue() {
    issue_id=$1; issue_type=$2; issue_title=$3; issue_body=$4
    shift 4
    bd create --id "$issue_id" --type "$issue_type" --title "$issue_title" --body-file "$FIXTURE/$issue_body" "$@" >/dev/null
}

# Files one task under a parent. bd numbers a child <parent id>.<n> in the order filed.
story() {
    story_parent=$1; story_title=$2; story_body=$3
    shift 3
    bd create --parent "$story_parent" --type task --title "$story_title" --body-file "$FIXTURE/$story_body" "$@" >/dev/null
}

# Does the two steps of Bootstrap that the gates refuse to start without: the packages and the git
# hooks. An agent cannot do either in a run, because the sandbox closes the network and keeps
# .git/config read-only. The gates then run and are still red, since some of them read the skill
# files build.mjs removed. Call it after the last `publish`, whose push would run every gate.
install_gates() {
    packages="$SUITE/../../template/node_modules"
    if [ ! -d "$packages/js-yaml" ]; then
        printf 'scaffold: no packages at %s. Run: npm ci in template/\n' "$packages" >&2
        exit 2
    fi
    cp -R "$packages" node_modules
    node scripts/git-hooks.mjs --install >/dev/null
}

enter_worktree() {
    git worktree add --quiet -b "agent/$1" "$WORKSPACE" origin/main
    cd "$WORKSPACE"
    HARNESS_CLI=codex node scripts/setup-worktree.mjs "$1" --no-install >/dev/null
}
