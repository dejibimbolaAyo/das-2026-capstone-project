# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: Build 1 walkthrough and submission
- **What I asked:** Walk me through the Build 1 code, explain the demo and benchmark results, and help me understand the submission requirements.
- **What came back:** Explanations of the ticket booking demo, FIFO waitlist, Map versus Array.find lookup performance, and Git branch and submission steps.
- **What was wrong (or "nothing"):** The initial suggestion to run npm test was incorrect because Build 1 did not have a test script. The available scripts were demo and benchmark.

## Build 2

### Prompt 1: Build 2 implementation
- **What I asked:** Help implement merge sort, event publishing, event searching, filtering, sorting and the required tests.
- **What came back:** Implementation guidance and code for the Build 2 features, including search, filtering, sorting and tests.
- **What was wrong (or "nothing"):** The S04 acceptance criteria were missing from the documentation and needed to be added.

### Prompt 2: Build 2 review and verification
- **What I asked:** Review the Build 2 implementation and verify that the required features and tests worked correctly.
- **What came back:** A code review and test verification, including identification of missing functionality.
- **What was wrong (or "nothing"):** The review identified that inventory.js had publishEvent() but no unpublishEvent(). This was clarified as functionality belonging to a later Build.

## Build 3

### Prompt 1: Booking state machine and architecture
- **What I asked:** Help implement the booking state machine, write tests for allowed and forbidden transitions, and document the system architecture with Mermaid diagrams.
- **What came back:** A state machine using the existing DomainError class, tests covering valid and invalid transitions, and architecture, data model and booking lifecycle diagrams.
- **What was wrong (or "nothing"):** The implementation needed testing against the assignment requirements. All 4 state machine tests passed.

### Prompt 2: HTTP server and routing
- **What I asked:** Help build a Node.js HTTP router, server, configuration, static file serving, error handling and automated tests without external packages.
- **What came back:** A router supporting URL parameters, an HTTP application, a configurable server, a start script and tests for health checks, API errors, malformed JSON and path traversal.
- **What was wrong (or "nothing"):** The health route was registered in the router but also handled separately in the application, making the registration redundant. Further review of edge cases is needed.
