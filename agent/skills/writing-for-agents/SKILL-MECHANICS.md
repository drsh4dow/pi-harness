# Skill mechanics

The skill-specific branch of [writing-for-agents](SKILL.md): frontmatter, invocation and router skills.

## Invocation

Give `SKILL.md` a `name` and `description` in the frontmatter. Choose who needs to find the skill:

- **Model and user.** Omit `disable-model-invocation` when an agent should discover the skill from a task. Write a description that names the distinct cases it helps with. A description costs context whenever the host lists it.
- **User on request.** Set `disable-model-invocation: true` for a command the user chooses. Write a one-line summary for the human. The user has to know when to reach for it.

Pi accepts an explicit `/skill:<name>` or `/skills:<name>` request even when the skill isn't in the model's list. `user-invocable: false` hides a command from the slash menu, a separate choice from model discovery.

Keep project-specific skills in the project. A link to a related skill offers more detail, not another required workflow. When two commands need the same reference, link to a plain file both can reach.

## Splitting by invocation

Split off a skill when the user needs an independent command or a distinct leading word should bring it to the agent's attention on its own. If only one branch needs the material, a reference inside the original skill can cost less attention.

## Router skills

When user commands multiply past what the human can remember, a router skill can list the choices and what each does. Give the user one name to remember and let them choose the command.
