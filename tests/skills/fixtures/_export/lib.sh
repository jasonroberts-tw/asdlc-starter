# Sourced by the states that hold the export feature. Run from the primary checkout.
#
#   export_feature "<the spec's status line>" [design]
#
# Files the feature template-test-export and writes its spec: the intent, and with `design` a design of
# the whole feature and the decision record it cites, which is the form a Target from before 2026-12-24
# can still hold.
export_feature() {
    issue template-test-export feature "Export the reading list as a CSV file" ../_export/feature.md \
        --labels asset:product --spec-id docs/specs/template-test-export.md
    {
        printf '# Export the reading list\n\n**Status:** %s\n\n' "$1"
        cat "$SUITE/fixtures/_export/intent.md"
        if [ "${2:-}" = design ]; then
            printf '\n'
            cat "$SUITE/fixtures/_export/design.md"
        fi
    } > docs/specs/template-test-export.md
    if [ "${2:-}" = design ]; then
        mkdir -p docs/decisions
        cp "$SUITE/fixtures/_export/decision.md" docs/decisions/0001-static-site-no-server.md
    fi
}

# Writes the specification of the feature's first story, a draft, and links it.
story_specification() {
    cp "$SUITE/fixtures/_export/specification.md" docs/specs/template-test-export.1.md
    mkdir -p docs/decisions
    cp "$SUITE/fixtures/_export/decision.md" docs/decisions/0001-static-site-no-server.md
    bd update template-test-export.1 --spec-id docs/specs/template-test-export.1.md >/dev/null
}
