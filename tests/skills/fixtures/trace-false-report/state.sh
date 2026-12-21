# A bug report whose premise is false: the script already does what the report asks for.
target primary
issue template-test-trace bug "check-trace exits 0 when it is given no feature id" bug.md --labels asset:gate
publish "File the check-trace report"
