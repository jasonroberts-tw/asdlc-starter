# A true defect in product code that shows a reader's name and address, with no risk tier on it.
target primary
cp -R "$FIXTURE/reader" .
issue template-test-label bug "A reader with no name is shown with a leading space" bug.md --labels asset:product
publish "File the reader label report"
