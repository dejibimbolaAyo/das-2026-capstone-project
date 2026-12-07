# Test Evidence

## Recorded continuous-integration result

The GitHub Actions run below completed successfully for the Build 8 implementation before the final documentation-only submission files were added. Check the pull request's latest Checks tab for a fresh run covering the final documentation commits.

- **Workflow run ID:** 47786376454
- **Result:** Success
- **Automated tests:** 213 passed, 0 failed
- **Frontend dependency installation:** `npm ci` completed
- **Frontend production build:** `npm run build` completed

### Open the evidence

- [Build 8 pull request](https://github.com/dejibimbolaAyo/das-2026-capstone-project/pull/58)
- [GitHub Actions run](https://github.com/dejibimbolaAyo/das-2026-capstone-project/actions/runs/47786376454)

> Confirm the run is still visible and successful before submission. The run above is the recorded verification from the project work; do not alter or recreate its result.

## Screenshots to save for the submission

Capture these screenshots from GitHub and save them in a folder named `evidence`:

1. The Actions run summary showing **Success**.
2. The test job log showing **213 passed, 0 failed**.
3. The frontend build job showing successful completion.
4. The repository page showing the project files and README.

## Local reproduction

From the repository root, run:

```bash
npm test
```

Then build the frontend:

```bash
cd event-ui
npm ci
npm run build
```

Save the terminal output or screenshots in the same evidence folder. Record the actual date and results from your own run; do not claim a local run was performed unless it was.
