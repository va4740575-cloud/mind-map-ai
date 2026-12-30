from __future__ import annotations

import json
import os
import re
import uuid
from typing import Any, Dict, List, Optional, Tuple

BRANCH_PALETTE = [
    "#6366f1",  # indigo
    "#0ea5e9",  # sky
    "#10b981",  # emerald
    "#f59e0b",  # amber
    "#ec4899",  # pink
    "#8b5cf6",  # violet
    "#14b8a6",  # teal
]

STYLE_INSTRUCTIONS = {
    "short_notes": (
        "Distill the input into ultra-concise, exam-ready SHORT NOTES (cheat-sheet style). "
        "Group into clear topic headings. Use punchy 2-4 word node labels and super short "
        "1-line notes (max 12 words) capturing only essential facts, formulas, or definitions. "
        "Cut all fluff."
    ),
    "balanced": "Organize logically into core concepts, practical applications, steps, challenges, and tools/resources.",
    "study": "Organize as a study guide with fundamentals, key definitions, core mechanisms, examples, exam tips, and revision checklist.",
    "brainstorm": "Organize creatively with fresh angles, bold ideas, user problems, quick experiments, differentiators, and future possibilities.",
    "project": "Organize as an execution plan with goals, architecture/scope, milestones, tech/resources, risks, and launch checklist.",
}


def _new_id() -> str:
    return uuid.uuid4().hex[:8]


def _clean_label(text: str, max_len: int = 80) -> str:
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip(" -•*\t")
    if len(cleaned) > max_len:
        cleaned = cleaned[: max_len - 1].rstrip() + "…"
    return cleaned or "Untitled"


def _normalize_node(
    raw: Any,
    depth: int = 0,
    branch_color: Optional[str] = None,
    max_depth: int = 4,
) -> Dict[str, Any]:
    if isinstance(raw, str):
        return {
            "id": _new_id(),
            "label": _clean_label(raw),
            "note": "",
            "color": branch_color,
            "collapsed": False,
            "children": [],
        }

    if not isinstance(raw, dict):
        return {
            "id": _new_id(),
            "label": _clean_label(str(raw)),
            "note": "",
            "color": branch_color,
            "collapsed": False,
            "children": [],
        }

    label = _clean_label(raw.get("label") or raw.get("title") or raw.get("name") or "Topic")
    note = str(raw.get("note") or raw.get("description") or "").strip()[:400]
    color = raw.get("color") or branch_color
    children_raw = raw.get("children") or []
    children: List[Dict[str, Any]] = []

    if depth < max_depth and isinstance(children_raw, list):
        for idx, child in enumerate(children_raw[:8]):
            child_color = BRANCH_PALETTE[idx % len(BRANCH_PALETTE)] if depth == 0 else color
            children.append(
                _normalize_node(
                    child,
                    depth=depth + 1,
                    branch_color=child_color,
                    max_depth=max_depth,
                )
            )

    return {
        "id": str(raw.get("id") or _new_id())[:24],
        "label": label,
        "note": note,
        "color": color if depth > 0 else "#4f46e5",
        "collapsed": bool(raw.get("collapsed", False)),
        "children": children,
    }


def _resolve_api_key(override_key: Optional[str] = None) -> Optional[str]:
    if override_key and override_key.strip():
        return override_key.strip()
    env_key = os.getenv("OPENAI_API_KEY", "").strip()
    return env_key or None


def get_openai_config() -> Dict[str, Any]:
    return {
        "configured": bool(os.getenv("OPENAI_API_KEY", "").strip()),
        "model": os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini",
    }


def _generate_via_openai(
    topic: str,
    depth: int,
    style: str,
    api_key: str,
) -> Dict[str, Any]:
    from openai import OpenAI

    model = get_openai_config()["model"]
    client = OpenAI(api_key=api_key, timeout=45.0)
    style_hint = STYLE_INSTRUCTIONS.get(style, STYLE_INSTRUCTIONS["balanced"])

    system_prompt = (
        "You are an expert mind-mapping assistant. "
        "Generate a crisp, structured, insightful mind map as valid JSON ONLY. "
        "Use this exact schema:\n"
        '{"label": "Central Title", "note": "1-sentence overview", "children": ['
        '{"label": "Branch", "note": "Short helpful note", "children": [...]}]}\n'
        "Rules:\n"
        "- Node labels must be concise (2 to 6 words).\n"
        "- Notes should be 1 short sentence (under 18 words) adding real value.\n"
        f"- Maximum depth below root: {depth - 1} levels (root counts as level 1).\n"
        "- Level 2 should have 5 to 6 distinct main branches.\n"
        "- Deeper levels should have 2 to 4 concrete sub-nodes.\n"
        f"- Style guidance: {style_hint}\n"
        "- Return JSON only, no markdown fences."
    )

    response = client.chat.completions.create(
        model=model,
        temperature=0.6,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"Create a mind map for:\n{topic.strip()}"},
        ],
    )

    content = (response.choices[0].message.content or "").strip()
    parsed = json.loads(content)
    return _normalize_node(parsed, depth=0, max_depth=depth)


def _expand_via_openai(
    map_title: str,
    node_label: str,
    path: List[str],
    existing_children: List[str],
    api_key: str,
) -> List[Dict[str, Any]]:
    from openai import OpenAI

    model = get_openai_config()["model"]
    client = OpenAI(api_key=api_key, timeout=30.0)
    context_path = " > ".join(path) if path else map_title
    existing_text = ", ".join(existing_children) if existing_children else "none"

    system_prompt = (
        "You expand a single node in a mind map with 3 to 4 fresh, non-duplicate child nodes. "
        "Return JSON ONLY with this exact schema:\n"
        '{"children": [{"label": "2-5 word sub-topic", "note": "1 short sentence"}]}'
    )
    user_prompt = (
        f"Mind map topic: {map_title}\n"
        f"Node path: {context_path}\n"
        f"Node to expand: {node_label}\n"
        f"Existing children (do not repeat): {existing_text}"
    )

    response = client.chat.completions.create(
        model=model,
        temperature=0.7,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    )
    parsed = json.loads((response.choices[0].message.content or "").strip())
    raw_children = parsed.get("children") or []
    return [
        _normalize_node(item, depth=2, max_depth=2)
        for item in raw_children[:5]
    ]


# ---------------------------------------------------------------------------
# Smart Offline Fallback Generator (works with zero API key!)
# ---------------------------------------------------------------------------

def _parse_outline_if_multiline(text: str) -> Optional[Dict[str, Any]]:
    """If the user pastes indented lines or bullet notes, convert directly to a mind map."""
    raw_lines = [line.rstrip() for line in text.splitlines() if line.strip()]
    if len(raw_lines) < 3:
        return None

    def _indent_level(line: str) -> int:
        expanded = line.expandtabs(2)
        return len(expanded) - len(expanded.lstrip(" "))

    def _strip_bullet(line: str) -> str:
        return re.sub(r"^\s*(?:[-*•]+|\d+[.)]|#+)\s*", "", line).strip()

    has_structure = any(
        re.match(r"^\s*(?:[-*•]+|\d+[.)]|#+)\s+", line) or _indent_level(line) > 0
        for line in raw_lines[1:]
    )
    if not has_structure:
        return None

    root_label = _clean_label(_strip_bullet(raw_lines[0]), 60)
    root: Dict[str, Any] = {
        "id": _new_id(),
        "label": root_label,
        "note": "Parsed directly from your structured notes.",
        "color": "#4f46e5",
        "collapsed": False,
        "children": [],
    }

    stack: List[Tuple[int, Dict[str, Any]]] = [(-1, root)]
    for line in raw_lines[1:]:
        is_heading = line.lstrip().startswith("#")
        indent = 0 if is_heading else _indent_level(line) + 1
        node: Dict[str, Any] = {
            "id": _new_id(),
            "label": _clean_label(_strip_bullet(line), 70),
            "note": "",
            "color": None,
            "collapsed": False,
            "children": [],
        }
        while len(stack) > 1 and stack[-1][0] >= indent:
            stack.pop()
        parent = stack[-1][1]
        if parent is root:
            node["color"] = BRANCH_PALETTE[len(root["children"]) % len(BRANCH_PALETTE)]
        else:
            node["color"] = parent.get("color")
        parent["children"].append(node)
        stack.append((indent, node))

    return root


def _domain_templates(topic_lower: str) -> Optional[List[Tuple[str, str, List[Tuple[str, str, List[str]]]]]]:
    """Curated, rich fallback trees for common domains."""
    if any(k in topic_lower for k in ["web dev", "full stack", "full-stack", "frontend", "backend", "fastapi", "javascript", "react"]):
        return [
            (
                "Frontend Foundations",
                "Build accessible, responsive user interfaces.",
                [
                    ("HTML & Semantics", "Accessible page structure and forms.", ["Semantic tags", "Forms & validation", "SEO basics"]),
                    ("CSS & Layout", "Modern responsive design systems.", ["Flexbox & Grid", "Variables & themes", "Mobile-first UI"]),
                    ("JavaScript Core", "Client-side state and interactivity.", ["DOM & Events", "Async / Fetch API", "ES modules"]),
                ],
            ),
            (
                "Backend & APIs",
                "Power data, logic, and security on the server.",
                [
                    ("REST Endpoints", "Clean resource routes and HTTP codes.", ["GET / POST / PUT", "Input validation", "Error handling"]),
                    ("Authentication", "Protect routes and user sessions.", ["Password hashing", "JWT / Sessions", "CORS rules"]),
                    ("AI & Integrations", "Connect third-party APIs safely.", ["OpenAI API calls", "Fallback handling", "Rate limits"]),
                ],
            ),
            (
                "Database Layer",
                "Persist and query application data reliably.",
                [
                    ("Schema Design", "Model entities and relationships.", ["Tables & keys", "Indexes", "JSON columns"]),
                    ("CRUD Operations", "Create, read, update, delete cleanly.", ["Parameterized SQL", "Migrations", "Backups"]),
                ],
            ),
            (
                "Testing & Quality",
                "Verify reliability before shipping changes.",
                [
                    ("API Testing", "Check happy paths and edge cases.", ["Swagger / Docs", "Unit tests", "Status checks"]),
                    ("UI Polish", "Ensure smooth experience on all screens.", ["Keyboard nav", "Loading states", "Empty states"]),
                ],
            ),
            (
                "Deployment",
                "Ship and monitor your app in production.",
                [
                    ("Environment Setup", "Separate dev and prod secrets.", [".env variables", "Dependencies", "Docker basics"]),
                    ("Hosting & Logs", "Keep the app fast and observable.", ["Reverse proxy", "HTTPS / TLS", "Health checks"]),
                ],
            ),
        ]

    if any(k in topic_lower for k in ["ai", "machine learning", "ml", "deep learning", "llm", "neural", "data science"]):
        return [
            (
                "Core Foundations",
                "Essential math and programming building blocks.",
                [
                    ("Python & Libraries", "Data handling and prototyping stack.", ["NumPy & Pandas", "Jupyter notebooks", "APIs"]),
                    ("Math Essentials", "Intuition behind models and learning.", ["Linear algebra", "Probability", "Calculus basics"]),
                ],
            ),
            (
                "Data Pipeline",
                "Garbage in, garbage out — curate quality data.",
                [
                    ("Collection & Cleaning", "Handle missing or noisy records.", ["Deduplication", "Normalization", "Labeling"]),
                    ("Feature Engineering", "Turn raw inputs into useful signals.", ["Embeddings", "Encoding", "Train/Test split"]),
                ],
            ),
            (
                "Model Types",
                "Pick the right paradigm for the problem.",
                [
                    ("Supervised Learning", "Learn from labeled input-output pairs.", ["Regression", "Classification", "Tree ensembles"]),
                    ("Generative AI & LLMs", "Prompting, RAG, and agent workflows.", ["Prompt design", "RAG / Vector DB", "Fine-tuning"]),
                ],
            ),
            (
                "Evaluation & Safety",
                "Measure quality, bias, and reliability.",
                [
                    ("Metrics", "Track performance quantitatively.", ["Accuracy / F1", "Latency & cost", "Human eval"]),
                    ("Responsible AI", "Reduce hallucinations and risk.", ["Guardrails", "Privacy", "Citations"]),
                ],
            ),
            (
                "Deployment (MLOps)",
                "Serve models reliably to real users.",
                [
                    ("Inference APIs", "Wrap models in scalable services.", ["FastAPI endpoints", "Streaming", "Caching"]),
                    ("Monitoring", "Spot drift and failures early.", ["Feedback loops", "Prompt versioning", "Alerts"]),
                ],
            ),
        ]

    if any(k in topic_lower for k in ["startup", "business", "marketing", "product", "saas", "launch"]):
        return [
            (
                "Problem & Audience",
                "Validate a painful, urgent need first.",
                [
                    ("Target Customer", "Define who feels the pain most.", ["ICP profile", "User interviews", "Top objections"]),
                    ("Value Proposition", "State why your solution wins.", ["Before vs after", "Key differentiator", "Proof points"]),
                ],
            ),
            (
                "MVP Product",
                "Ship the smallest useful version fast.",
                [
                    ("Core Features", "Solve the #1 job exceptionally well.", ["Must-have list", "Cut scope", "Onboarding flow"]),
                    ("Feedback Loop", "Learn from early adopters weekly.", ["Analytics", "Bug triage", "Iteration cycle"]),
                ],
            ),
            (
                "Go-To-Market",
                "Find repeatable customer acquisition.",
                [
                    ("Channels", "Focus on 1–2 channels initially.", ["Content / SEO", "Communities", "Direct outreach"]),
                    ("Positioning", "Clear messaging that converts.", ["Landing page", "Demo video", "Social proof"]),
                ],
            ),
            (
                "Pricing & Revenue",
                "Build a sustainable unit economic model.",
                [
                    ("Monetization", "Align price with delivered value.", ["Free trial / tier", "Monthly vs annual", "Upgrades"]),
                    ("Key Metrics", "Track health without vanity numbers.", ["MRR & growth", "Churn rate", "CAC vs LTV"]),
                ],
            ),
            (
                "Operations & Risks",
                "Stay resilient as you grow.",
                [
                    ("Execution", "Simple weekly rhythm and ownership.", ["90-day goals", "Budget runway", "Legal basics"]),
                    ("Risk Mitigation", "Spot blockers before they stall growth.", ["Competitor shifts", "Tech debt", "Support load"]),
                ],
            ),
        ]

    if any(k in topic_lower for k in ["study", "exam", "revision", "learn", "course", "syllabus", "college"]):
        return [
            (
                "Syllabus Breakdown",
                "Map out what matters most before reading.",
                [
                    ("High-Weight Topics", "Prioritize high-impact chapters.", ["Past paper trends", "Core concepts", "Weak areas"]),
                    ("Time Plan", "Pace study sessions sustainably.", ["Weekly schedule", "Daily blocks", "Buffer days"]),
                ],
            ),
            (
                "Active Learning",
                "Build memory through recall, not rereading.",
                [
                    ("Recall Techniques", "Test yourself constantly.", ["Flashcards", "Feynman method", "Mind maps"]),
                    ("Problem Practice", "Apply theory under realistic rules.", ["Worked examples", "Timed drills", "Error log"]),
                ],
            ),
            (
                "Notes & Resources",
                "Keep concise, searchable study material.",
                [
                    ("Summary Sheets", "Distill chapters to one page.", ["Formulas", "Key diagrams", "Mnemonics"]),
                    ("Best Sources", "Stick to trusted references.", ["Textbooks", "Lecture notes", "Video explainers"]),
                ],
            ),
            (
                "Revision Strategy",
                "Lock knowledge in before exam day.",
                [
                    ("Spaced Repetition", "Review at growing intervals.", ["Day 1 / 3 / 7", "Mock exams", "Rapid recap"]),
                    ("Exam Day Prep", "Perform calmly and accurately.", ["Sleep & hydration", "Time per question", "Final check"]),
                ],
            ),
        ]

    return None


def _extract_short_notes_from_paragraph(text: str, depth: int) -> Optional[Dict[str, Any]]:
    """Turn pasted lecture text / textbook paragraphs into crisp short-note mind maps (no API key needed)."""
    raw = text.strip()
    if len(raw) < 70:
        return None

    # Split into clean sentences (keeping lines separated too)
    chunks: List[str] = []
    for line in raw.splitlines():
        line = re.sub(r"^\s*(?:[-*•]+|\d+[.)])\s*", "", line).strip()
        if not line:
            continue
        parts = re.split(r"(?<=[.!?])\s+", line)
        for p in parts:
            p = p.strip()
            if len(p) >= 12:
                chunks.append(p)

    if len(chunks) < 2:
        return None

    stopwords = {
        "is", "am", "are", "was", "were", "be", "been", "being", "it", "in", "on", "at",
        "to", "of", "by", "as", "an", "or", "if", "so", "do", "does", "did",
        "the", "and", "for", "that", "this", "with", "from", "have", "has", "had",
        "not", "but", "can", "will", "into", "also", "more", "very", "used", "using",
        "which", "their", "they", "them", "such", "only", "when", "where", "what",
        "who", "how", "why", "its", "about", "between", "through", "during", "before",
        "after", "above", "below", "each", "other", "some", "most", "many", "much",
        "over", "under", "again", "then", "than", "because", "while", "these", "those",
        "could", "would", "should",
    }

    def _compact_phrase(sentence: str, max_words: int = 4) -> str:
        s = re.sub(
            r"^\s*(?:for example|for instance|in addition|however|therefore|thus|moreover|finally|next|then|first|second|e\.g\.?)[,:\s]+",
            "",
            sentence,
            flags=re.I,
        )
        s = re.sub(r"[^\w\s\-/+]", " ", s)
        words = [w for w in s.split() if len(w) > 1]
        key_words = [w for w in words if w.lower() not in stopwords]
        chosen = key_words[:max_words] if len(key_words) >= 2 else words[:max_words]
        phrase = " ".join(chosen).strip()
        return _clean_label(phrase[:1].upper() + phrase[1:] if phrase else "Key Point", 44)

    def _short_summary(sentence: str, max_words: int = 24) -> str:
        words = sentence.strip().split()
        if len(words) <= max_words:
            return sentence.strip()
        return " ".join(words[:max_words]).rstrip(",;:") + "…"

    # Pick title from first heading-like phrase, definition subject, or top keywords
    first_chunk = chunks[0]
    def_title_match = re.match(r"^([^.,;:]{2,38})\s+(?:is|are|refers to|means|defined as)\s+", first_chunk, flags=re.I)
    if ":" in first_chunk and len(first_chunk.split(":")[0].split()) <= 6:
        title = _clean_label(first_chunk.split(":")[0], 46)
    elif def_title_match:
        title = _clean_label(def_title_match.group(1), 46)
    else:
        title = _compact_phrase(first_chunk, max_words=4)

    # Extract definitions ("X is Y", "X: Y", "X means Y")
    definitions: List[Tuple[str, str]] = []
    key_points: List[Tuple[str, str]] = []
    examples: List[Tuple[str, str]] = []
    steps_or_uses: List[Tuple[str, str]] = []

    for s in chunks:
        low = s.lower()
        if ":" in s and 1 <= len(s.split(":", 1)[0].split()) <= 5:
            term, desc = s.split(":", 1)
            definitions.append((_clean_label(term, 36), _short_summary(desc)))
        elif re.match(r"^[^.,;]{3,38}\s+(?:is|are|refers to|means|defined as)\s+", s, flags=re.I):
            m = re.match(r"^([^.,;]{3,38})\s+(?:is|are|refers to|means|defined as)\s+(.+)$", s, flags=re.I)
            if m:
                definitions.append((_clean_label(m.group(1), 36), _short_summary(m.group(2))))
        elif any(k in low for k in ["for example", "such as", "e.g.", "like ", "instance"]):
            examples.append((_compact_phrase(s, 4), _short_summary(s)))
        elif any(k in low for k in ["step", "first", "next", "then", "finally", "used to", "helps", "allows", "enables", "benefit", "advantage", "application"]):
            steps_or_uses.append((_compact_phrase(s, 4), _short_summary(s)))
        else:
            key_points.append((_compact_phrase(s, 4), _short_summary(s)))

    # Collect top keywords for quick revision tags
    freq: Dict[str, int] = {}
    for w in re.findall(r"\b[A-Za-z][A-Za-z0-9\-]{2,}\b", raw):
        wl = w.lower()
        if wl not in stopwords:
            freq[wl] = freq.get(wl, 0) + 1
    top_keywords = [k.title() for k, _ in sorted(freq.items(), key=lambda x: x[1], reverse=True)[:5]]

    groups: List[Tuple[str, str, List[Tuple[str, str]]]] = []
    if definitions:
        groups.append(("Key Definitions", "Important terms to memorize.", definitions[:5]))
    if key_points:
        groups.append(("Core Points", "Main ideas in short.", key_points[:5]))
    if steps_or_uses:
        groups.append(("Uses & Steps", "How it works or applies.", steps_or_uses[:4]))
    if examples:
        groups.append(("Examples", "Quick memory anchors.", examples[:4]))
    if top_keywords:
        groups.append(("Keywords to Recall", "Scan these before exams.", [(kw, "") for kw in top_keywords]))

    if not groups:
        return None

    root: Dict[str, Any] = {
        "id": _new_id(),
        "label": title,
        "note": f"Short notes distilled from {len(chunks)} key sentences.",
        "color": "#4f46e5",
        "collapsed": False,
        "children": [],
    }

    for idx, (g_label, g_note, items) in enumerate(groups):
        color = BRANCH_PALETTE[idx % len(BRANCH_PALETTE)]
        branch: Dict[str, Any] = {
            "id": _new_id(),
            "label": g_label,
            "note": g_note,
            "color": color,
            "collapsed": False,
            "children": [],
        }
        if depth >= 2:
            for item_label, item_note in items:
                branch["children"].append(
                    {
                        "id": _new_id(),
                        "label": item_label,
                        "note": item_note,
                        "color": color,
                        "collapsed": False,
                        "children": [],
                    }
                )
        root["children"].append(branch)

    return root


def _style_generic_branches(topic: str, style: str) -> List[Tuple[str, str, List[Tuple[str, str, List[str]]]]]:
    t = _clean_label(topic, 32)
    if style == "short_notes":
        return [
            ("Definition", f"One-line meaning of {t}.", [("What Is It?", f"Core idea of {t} in 1 line.", ["Main keyword", "Core purpose"]), ("Why Important", "Key impact or value.", ["Top benefit", "Main use"])]),
            ("Key Points", "Must-remember facts only.", [("Point 1", "Primary concept or rule.", ["Fact A", "Fact B"]), ("Point 2", "Supporting mechanism.", ["Input", "Output"]), ("Point 3", "Key takeaway to recall.", ["Summary line", "Link to exam"])]),
            ("Types / Parts", "Quick classification breakdown.", [("Main Categories", "List core types briefly.", ["Type 1", "Type 2", "Type 3"]), ("Differences", "Spot contrast in 1 glance.", ["Compare A vs B", "Unique trait"])]),
            ("Examples", "Real-world memory hooks.", [("Simple Example", f"Everyday case of {t}.", ["Scenario", "Result"]), ("Exam Example", "Classic textbook case.", ["Keyword clue", "Answer hint"])]),
            ("Quick Recap", "10-second revision box.", [("Keywords", "Trigger words for recall.", ["Term 1", "Term 2", "Term 3"]), ("Common Trap", "Mistake to avoid.", ["Watch out for…", "Double check"])]),
        ]
    if style == "study":
        return [
            ("Fundamentals", f"Core building blocks of {t}.", [("Key Definitions", "Essential terms to know.", ["Primary terms", "Core principles", "Scope"]), ("Why It Matters", "Real-world importance and context.", ["Use cases", "Impact", "Connections"])]),
            ("Core Concepts", f"Main mechanisms inside {t}.", [("How It Works", "Step-by-step mental model.", ["Inputs", "Process", "Outputs"]), ("Patterns & Rules", "Recurring structures to remember.", ["Best rules", "Exceptions", "Shortcuts"])]),
            ("Examples & Practice", f"Apply {t} actively.", [("Worked Examples", "Walk through classic cases.", ["Simple case", "Intermediate case", "Edge case"]), ("Self-Testing", "Check understanding quickly.", ["Practice prompts", "Mini quiz", "Teach it back"])]),
            ("Common Mistakes", "Avoid frequent misunderstandings.", [("Confusion Points", "Topics learners mix up.", ["False assumptions", "Edge traps", "Quick fixes"]), ("Verification", "Spot errors early.", ["Sanity checks", "Peer review", "Error log"])]),
            ("Revision Plan", "Retain mastery long-term.", [("Summary Sheet", "One-page visual recap.", ["Key takeaways", "Diagrams", "Mnemonics"]), ("Spaced Review", "Lock into long-term memory.", ["Day 1 review", "Day 7 recap", "Mock run"])]),
        ]
    if style == "project":
        return [
            ("Goals & Scope", f"Define success for {t}.", [("Objectives", "Clear measurable outcomes.", ["Primary goal", "Success metric", "Non-goals"]), ("Stakeholders", "Who builds and uses it.", ["End users", "Core team", "Reviewers"])]),
            ("Planning & Design", "Blueprint before building.", [("Architecture", "Structure components cleanly.", ["Core modules", "Data flow", "Interfaces"]), ("UX & Requirements", "Prioritize must-have flows.", ["MVP features", "User journey", "Edge cases"])]),
            ("Execution Milestones", "Break delivery into phases.", [("Phase 1: MVP", "Get the core working fast.", ["Prototype", "Core logic", "Smoke test"]), ("Phase 2: Polish", "Harden and refine experience.", ["Testing", "Performance", "Documentation"])]),
            ("Resources & Stack", "Pick tools and budget wisely.", [("Tools & Tech", "Choose reliable, simple tools.", ["Frontend", "Backend", "Automation"]), ("Time & Effort", "Estimate realistically.", ["Sprint plan", "Dependencies", "Buffer time"])]),
            ("Risks & Launch", "Ship smoothly and monitor.", [("Key Risks", "Plan mitigations ahead.", ["Scope creep", "Blockers", "Fallbacks"]), ("Launch Checklist", "Final steps before release.", ["QA pass", "Deployment", "Feedback loop"])]),
        ]
    if style == "brainstorm":
        return [
            ("Big Opportunities", f"Fresh angles around {t}.", [("Untapped Gaps", "Where current options fall short.", ["Pain points", "Underserved users", "Friction"]), ("Bold Ideas", "Think 10x before filtering.", ["Automation", "Personalization", "Remixes"])]),
            ("User Perspectives", "See it from multiple viewpoints.", [("Beginners", "Make the first step effortless.", ["Quick wins", "Templates", "Guidance"]), ("Power Users", "Unlock speed and depth.", ["Shortcuts", "Customization", "Exports"])]),
            ("Quick Experiments", "Test assumptions cheaply.", [("48-Hour Prototype", "Build just enough to learn.", ["Mockup", "Manual test", "5-user feedback"]), ("Signals to Watch", "Know what works fast.", ["Engagement", "Repeat use", "Word of mouth"])]),
            ("Creative Twists", "Differentiate in memorable ways.", [("Combinations", "Pair with adjacent trends.", ["AI assistance", "Community", "Visual formats"]), ("Simplicity Angle", "Remove unnecessary steps.", ["Zero setup", "Smart defaults", "One-click flow"])]),
            ("Next Actions", "Turn ideas into momentum.", [("Top 3 Picks", "Prioritize high impact & ease.", ["Quick win", "Flagship bet", "Wildcard"]), ("First Step", "Concrete action for today.", ["Define test", "Assign owner", "Set deadline"])]),
        ]

    # balanced default
    return [
        ("Overview & Foundations", f"Essential concepts behind {t}.", [("Core Definition", "What it is in plain words.", ["Key purpose", "Main components", "Scope"]), ("Key Principles", "Ideas that guide good decisions.", ["First principles", "Trade-offs", "Standards"])]),
        ("Components & Structure", f"How {t} breaks down into parts.", [("Building Blocks", "Core elements working together.", ["Inputs", "Core engine", "Outputs"]), ("Relationships", "How parts connect and flow.", ["Dependencies", "Workflow", "Bottlenecks"])]),
        ("Practical Steps", f"How to get started with {t}.", [("Step 1: Prepare", "Set up basics and goals.", ["Research", "Requirements", "Checklist"]), ("Step 2: Apply", "Build momentum with action.", ["First draft", "Feedback", "Iterate"])]),
        ("Tools & Resources", "Accelerate progress efficiently.", [("Recommended Tools", "Reliable platforms and aids.", ["Starter tools", "Templates", "Automation"]), ("Learning Sources", "Go deeper when ready.", ["Guides", "Examples", "Communities"])]),
        ("Challenges & Solutions", "Plan for common hurdles.", [("Typical Obstacles", "What slows people down.", ["Complexity", "Time limits", "Quality gaps"]), ("Best Practices", "Proven habits for success.", ["Keep it simple", "Measure results", "Review often"])]),
    ]


def _generate_fallback(topic: str, depth: int, style: str) -> Dict[str, Any]:
    parsed_outline = _parse_outline_if_multiline(topic)
    if parsed_outline:
        return parsed_outline

    extracted_notes = _extract_short_notes_from_paragraph(topic, depth=depth)
    if extracted_notes:
        return extracted_notes

    clean_title = _clean_label(topic.splitlines()[0], 60)
    template = _domain_templates(topic.lower()) or _style_generic_branches(clean_title, style)

    root: Dict[str, Any] = {
        "id": _new_id(),
        "label": clean_title,
        "note": f"Short notes for {clean_title}." if style == "short_notes" else f"Smart {style} mind map for {clean_title}.",
        "color": "#4f46e5",
        "collapsed": False,
        "children": [],
    }

    for b_idx, (b_label, b_note, sub_items) in enumerate(template):
        b_color = BRANCH_PALETTE[b_idx % len(BRANCH_PALETTE)]
        branch_node: Dict[str, Any] = {
            "id": _new_id(),
            "label": b_label,
            "note": b_note,
            "color": b_color,
            "collapsed": False,
            "children": [],
        }

        if depth >= 3:
            for s_label, s_note, leaf_items in sub_items:
                sub_node: Dict[str, Any] = {
                    "id": _new_id(),
                    "label": s_label,
                    "note": s_note,
                    "color": b_color,
                    "collapsed": False,
                    "children": [],
                }
                if depth >= 4:
                    for leaf_label in leaf_items:
                        sub_node["children"].append(
                            {
                                "id": _new_id(),
                                "label": leaf_label,
                                "note": "",
                                "color": b_color,
                                "collapsed": False,
                                "children": [],
                            }
                        )
                branch_node["children"].append(sub_node)

        root["children"].append(branch_node)

    return root


def _expand_fallback(node_label: str, existing_children: List[str]) -> List[Dict[str, Any]]:
    clean = _clean_label(node_label, 35)
    existing_lower = {c.lower() for c in existing_children}
    candidates = [
        (f"Key Aspects", f"Most important elements of {clean}."),
        (f"Step-by-Step Guide", f"Practical sequence to apply {clean}."),
        (f"Real Examples", f"Concrete examples showing {clean} in action."),
        (f"Common Pitfalls", f"Mistakes to avoid when handling {clean}."),
        (f"Tools & Tips", f"Helpful shortcuts and tools for {clean}."),
        (f"Next Questions", f"Open questions worth exploring about {clean}."),
    ]
    picked: List[Dict[str, Any]] = []
    for label, note in candidates:
        if label.lower() in existing_lower:
            continue
        picked.append(
            {
                "id": _new_id(),
                "label": label,
                "note": note,
                "color": None,
                "collapsed": False,
                "children": [],
            }
        )
        if len(picked) == 3:
            break
    return picked


def generate_mindmap(
    topic: str,
    depth: int = 3,
    style: str = "short_notes",
    api_key: Optional[str] = None,
) -> Tuple[Dict[str, Any], str, Optional[str]]:
    resolved_key = _resolve_api_key(api_key)
    if resolved_key:
        try:
            root = _generate_via_openai(topic, depth=depth, style=style, api_key=resolved_key)
            return root, "openai", None
        except Exception as exc:
            err_msg = str(exc)
            if len(err_msg) > 140:
                err_msg = err_msg[:137] + "..."
            root = _generate_fallback(topic, depth=depth, style=style)
            return (
                root,
                "fallback",
                f"OpenAI call failed ({err_msg}). Generated using the built-in smart fallback instead.",
            )

    root = _generate_fallback(topic, depth=depth, style=style)
    return (
        root,
        "fallback",
        "No OpenAI API key configured — using built-in smart generator. Add OPENAI_API_KEY in .env or Settings for live GPT mind maps.",
    )


def expand_node(
    map_title: str,
    node_label: str,
    path: List[str],
    existing_children: List[str],
    api_key: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], str, Optional[str]]:
    resolved_key = _resolve_api_key(api_key)
    if resolved_key:
        try:
            children = _expand_via_openai(
                map_title=map_title,
                node_label=node_label,
                path=path,
                existing_children=existing_children,
                api_key=resolved_key,
            )
            return children, "openai", None
        except Exception as exc:
            err_msg = str(exc)
            if len(err_msg) > 140:
                err_msg = err_msg[:137] + "..."
            children = _expand_fallback(node_label, existing_children)
            return (
                children,
                "fallback",
                f"OpenAI expand failed ({err_msg}). Added smart fallback sub-nodes instead.",
            )

    children = _expand_fallback(node_label, existing_children)
    return (
        children,
        "fallback",
        "No OpenAI API key configured — expanded using built-in smart suggestions.",
    )
