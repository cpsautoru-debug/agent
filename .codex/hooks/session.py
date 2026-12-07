"""Read-only session reminder. No network, mutations or secrets."""
import json

if __name__ == "__main__":
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "SessionStart",
        "additionalContext": "Follow AGENTS.md and the approved current phase. Confirm scope and relevant tests; no merge, deployment or external writes without explicit permission."}}))
