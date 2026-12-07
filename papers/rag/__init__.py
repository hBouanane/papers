"""Ask your whole library: find the passages in your papers that answer a question, and answer from them, citing the
paper and the page.

    passages.py  each paper cut into short passages, each with its page; kept up to date in the background
    embed.py     search by meaning, when it's turned on: your AI provider's embeddings, Ollama, or a small model on
                 this computer (an optional install); off by default, so nothing more is needed
    search.py    keywords (always; SQLite's own full-text search) and meaning (when on), blended
    answer.py    the AI answers from the passages found, citing each one

Everything stays on this computer unless you choose a provider for search by meaning (then the passages' text is
sent to it once, to be turned into vectors, and each question when you ask).
"""
