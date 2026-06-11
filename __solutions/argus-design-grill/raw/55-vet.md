[
  {
    "question": "Who is authorized to make operational decisions in ARGUS, and are authority boundaries explicit between human operator, local agents, UI, API clients, hooks, and PI extension code?",
    "rationale": "The current governance seed mainly tests guarantee wording, not the governance axis itself: who decides what and where separation of authority is enforced. The design exposes the UI/API to both humans and in-harness agents, has mutable admin/pricing endpoints, hook installation behavior, pruning, retention, and full-content capture defaults, but the plan does not directly interrogate ownership of those decisions or prevention of agents influencing operator-facing state.",
    "stakes": "high",
    "taxonomy": "governance"
  }
]

