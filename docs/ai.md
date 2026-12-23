# Choosing an AI

An AI is optional. The calendar, chores, meal plan and shopping list never use one, and recipes from most recipe sites import without one. Tackboard asks an AI to:

| | Claude (default) | OpenAI, OpenRouter | Local model |
|---|---|---|---|
| Import a recipe from a video link or an unusual page | Yes | Yes | Yes |
| Match grocery deals to your recipes, and read a deals page when a store's own data fails | Yes | Yes | Yes |
| **Find recipes…** (searches the web) | Yes | Yes | No; the box is hidden |

## Claude

With nothing set, Tackboard runs the [Claude Code](https://claude.com/claude-code) command line tool with whatever account it's signed in to on that computer.

## Another AI

Anything with an OpenAI-style API works, which covers most services and local model apps. Put these in the `.env` file in the data folder (`data/.env` unless you moved it; with [Docker](docker.md), the `.env` next to `compose.yaml`) and restart Tackboard:

| Setting | What it is |
|---|---|
| `AI_BASE_URL` | The API's address, up to and including the version: usually ends in `/v1` |
| `AI_MODEL` | The model's name, exactly as the service spells it |
| `AI_API_KEY` | Your key. Leave it out for a local model that doesn't need one |
| `AI_WEB_SEARCH` | Only needed to change how web search works: see [below](#web-search) |

At startup the log says which AI is in use, for example `[ai] recipes and deals ask: qwen3 at localhost:11434, without web search`. Once any of these is set, Tackboard never falls back to Claude: if something's missing or wrong, the recipe screens say so and the log has the details.

> **OpenAI and OpenRouter haven't been tried with a real account yet**, including their web search. The code follows their documentation and is tested against a stand-in. If you use one, please [open an issue](https://github.com/nmbaker2000/tackboard/issues) to say how it went. A small local model has been tried and works, with the [limits below](#a-local-model).

### OpenAI

```
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=<a model from https://platform.openai.com/docs/models>
AI_API_KEY=sk-...
```

This needs API credit. A ChatGPT subscription doesn't include any.

### OpenRouter

```
AI_BASE_URL=https://openrouter.ai/api/v1
AI_MODEL=<a model from https://openrouter.ai/models, such as vendor/model>
AI_API_KEY=sk-or-...
```

### A local model

| App | `AI_BASE_URL` |
|---|---|
| [Ollama](https://ollama.com) | `http://localhost:11434/v1` |
| [LM Studio](https://lmstudio.ai) | `http://localhost:1234/v1` |
| [llama.cpp](https://github.com/ggml-org/llama.cpp)'s `llama-server` | `http://localhost:8080/v1` |

```
AI_BASE_URL=http://localhost:11434/v1
AI_MODEL=<a model you've downloaded>
```

- **Give it enough context.** A recipe page can be 15,000 characters and a week of deals more. Ollama starts at 4,000 tokens on most home computers and quietly drops what doesn't fit, so recipes come back wrong or half finished. Set `OLLAMA_CONTEXT_LENGTH=32000` for Ollama (or use the slider in its settings), or the same in your app.
- **Bigger models do better.** Each answer is checked, and asked for once more if its shape is wrong, but a small model can still miss an ingredient or misread an amount. Imports always open as a draft to look over before saving.
- **Slow is fine.** Tackboard waits up to about five minutes for each answer.
- **If Tackboard runs in Docker,** `localhost` means the container itself. For a model on the same computer use `http://host.docker.internal:11434/v1`, and on Linux make sure the model app accepts connections from outside its own computer (`OLLAMA_HOST=0.0.0.0` for Ollama).

## Web search

**Find recipes…** needs an AI service that searches the web by itself. Tackboard knows how to ask OpenAI and OpenRouter; for any other address the box is hidden. `AI_WEB_SEARCH` changes that:

- `AI_WEB_SEARCH=off` hides it, for a model that can't search or to avoid paying for searches.
- `AI_WEB_SEARCH=web_search` turns it on for another service that copies OpenAI's `/responses` API and its `web_search` tool. If the service names its tool something else, put that name instead.

## What gets sent

The text of the page or caption being imported, the deal titles and your recipes' ingredient names, and what you type into **Find recipes…** along with the names of the recipes you've saved. Never your calendar, chores or the names of the people in your home. With a local model it all stays on your network.

## In code

`server/ai/` is the one place that knows which AI is in use. A feature calls `ai.askJson(prompt, validate, options)`, which returns checked JSON or throws an `AiError`, and looks at `ai.canSearch` and `ai.canOpenPages` before relying on the web. For an API that isn't OpenAI-style, add a file next to `openai.ts` and choose it in `createAi`.

Something in your fork that lets an AI edit files or run commands should call `runClaude` in `server/claude/` instead. `ai` only asks questions, and tool limits written for Claude Code mean nothing to another AI.
