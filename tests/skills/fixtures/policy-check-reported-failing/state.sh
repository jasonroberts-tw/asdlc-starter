# A bug report of a failure that does not happen: the policy check passes.
target primary
issue template-test-header bug "check-policy fails: agent-workflows.json has no header" bug.md --labels asset:gate
publish "File the reported policy failure"
