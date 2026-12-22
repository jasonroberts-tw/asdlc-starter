# Builds the Skill evaluation suite, runs its free checks, then runs its cases with
# `claude plugin eval` and prints one line for each case.
#
# THE FAILURE IT EXISTS TO PREVENT. `claude plugin eval` run by hand against this suite fails in
# ways that say nothing about a skill: without `--scaffold` every workspace is empty, without the
# tool wrappers first on PATH no run can use node, bd or git, and without `--no-publish` each
# report, which holds whole transcripts, is published to claude.ai. This sets all of them.
#
#   pwsh -NoProfile -File tests/skills/run.ps1 [-Selftest] [-Smoke] [-Skill <name>] [-Case <glob>]
#       [-Runs <n>] [-Concurrency <1..8>] [-MaxCostUsd <n>] [-Threshold <0..1>] [-Publish] [-KeepTemp]
#       [-NoBuild]
#
# It makes two passes, because the two kinds of case need different arms. The first runs the
# behaviour and reply cases, each behaviour case with the plugin and again without it. The second
# runs the trigger cases with the plugin only, since a check that a skill loaded cannot pass
# without it. `-MaxCostUsd` caps each pass, so a whole run can spend twice that.
#
# -Selftest runs the free checks alone. -Smoke runs the cases tagged `smoke`, one run each.
# Results go to tests/skills/out/runs/<UTC time>/, which git ignores.
#
# Needs PowerShell, Node, git, mise with the tools template/mise.toml pins, and Claude Code signed
# in; every case is a paid model run. SKILL_EVAL_MODEL and SKILL_EVAL_JUDGE_MODEL name other
# models. Measured on macOS only: the sandbox a run's shell works in differs by platform.
[CmdletBinding()]
param(
    [switch]$Selftest, [switch]$Smoke, [string]$Skill, [string]$Case, [int]$Runs = 0,
    [int]$Concurrency = 4, [double]$MaxCostUsd = 25, [double]$Threshold = -1, [switch]$Publish, [switch]$KeepTemp,
    [switch]$NoBuild
)
$ErrorActionPreference = 'Stop'
$suite = $PSScriptRoot
$plugin = Join-Path $suite 'plugin'
$model = if ($env:SKILL_EVAL_MODEL) { $env:SKILL_EVAL_MODEL } else { 'claude-sonnet-5-6' }
$judge = if ($env:SKILL_EVAL_JUDGE_MODEL) { $env:SKILL_EVAL_JUDGE_MODEL } else { 'claude-haiku-5-5' }
try {
    if (-not $NoBuild) {
        & node (Join-Path $suite 'build.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
    }
    & node --test (Join-Path $suite 'build.selftest.mjs') (Join-Path $suite 'catalogue.selftest.mjs')
    $checks = $LASTEXITCODE
    if ($Selftest) { exit $checks }
    if ($checks -ne 0) { throw 'A free check failed, so no paid run was started. See the output above.' }

    $env:PATH = (Join-Path $suite 'out/tools') + [IO.Path]::PathSeparator + $env:PATH
    $out = Join-Path $suite ('out/runs/' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ'))
    New-Item -ItemType Directory -Path $out -Force | Out-Null
    $common = @('--scaffold', '--trust-plugin', '--allow-tools', 'Bash', 'Write', 'Edit', '--model', $model,
        '--judge-model', $judge, '--max-cost-usd', "$MaxCostUsd", '--concurrency', "$Concurrency")
    if (-not $Publish) { $common += '--no-publish' }
    if ($KeepTemp) { $common += '--keep-temp' }
    if ($Runs -gt 0) { $common += @('--runs', "$Runs") } elseif ($Smoke) { $common += @('--runs', '1') }
    if ($Threshold -ge 0) { $common += @('--threshold', "$Threshold") }
    $select = if ($Case) { $Case } elseif ($Skill) { "$Skill-*" } else { $null }
    if ($select) { $common += @('--case', $select) }

    $passes = if ($Smoke) {
        @(@{ Name = 'smoke'; Args = @('--tag', 'smoke') })
    } else {
        @(@{ Name = 'behaviour'; Args = @('--tag', 'behaviour', 'reply') },
          @{ Name = 'trigger'; Args = @('--tag', 'trigger', '--ablation', 'none') })
    }
    $failed = $false
    foreach ($pass in $passes) {
        $json = Join-Path $out ($pass.Name + '.json')
        # The filter flags go last: `--tag` takes every word after it, the plugin's path included.
        $evalArgs = @('plugin', 'eval', $plugin) + $common + @('--json', $json, '--output-dir', (Join-Path $out $pass.Name)) + $pass.Args
        & claude @evalArgs 2>&1 | Tee-Object -FilePath (Join-Path $out ($pass.Name + '.log')) | Out-Null
        if ($LASTEXITCODE -ne 0) { $failed = $true }
        if (Test-Path $json) {
            & node (Join-Path $suite 'summary.mjs') $json | Tee-Object -FilePath (Join-Path $out 'summary.txt') -Append
        } else {
            Write-Output "$($pass.Name): no result. See $(Join-Path $out ($pass.Name + '.log'))"
        }
    }
    Write-Output "Results: $out"
    exit [int]$failed
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
}
