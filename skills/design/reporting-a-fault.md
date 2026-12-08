# When the user is unhappy with Plumb's guidance

Read this when the user dislikes something that came from this skill: a question it asked, a recommendation it made,
a direction it steered towards, or how it handled their feedback.

A change of mind is not a fault. "Make it warmer" is input; revise and carry on. A fault is when the skill's own
advice or process led somewhere the user did not want: it recommended a direction that ignored what they had said,
asked ten questions where two would do, or kept an idea they had already turned down.

## What to do

1. **Fix the design first.** The user came for a design, not to file reports. Put right what they are unhappy with.
2. **Say it plainly.** One sentence: the advice was at fault, and which advice. No apology spiral, no defence.
3. **Recommend an issue, once.** Tell them the people who maintain Plumb can only fix its advice if they hear about
   it, and that a short report helps the next person. Ask whether they would like you to draft it. Recommend it once
   per fault; if they decline, drop it and do not bring it up again for that fault.

## Opening the issue

If they say yes, draft it under these headings, which match the repository's guidance form:

- **Where did it go wrong?** (the questions, a recommendation, the direction, the design it built, how feedback was
  handled, the design file, or something else)
- **What you were designing**: the kind of screen and its audience, in general terms.
- **What Plumb recommended or did**: quoted as closely as you can.
- **Why that was wrong for you**: what they saw and what they wanted instead, in their words.
- **Plumb version**

Describe the project in general terms. Leave out its name, client names, real data, internal links, file contents and
anything else private, unless the user tells you to include it.

Show the user the complete text and the title (`guidance: <short summary>`) and ask for their approval or edits. An
issue is public and stays public; nothing is sent until they have seen exactly what will be posted and said yes.

Then:

- If the `gh` command is installed and signed in, and the user wants you to post it, create it with
  `gh issue create --repo svenbledt/plumb --label guidance` using the approved title and text, and give them the
  link. It is posted from their GitHub account, so say that before posting.
- Otherwise, give them the text to paste and this link:
  `https://github.com/svenbledt/plumb/issues/new?template=design-guidance.yml`

The same route serves a bug (the skill failed or stopped) or an idea, with the label `bug` or `enhancement` and the
matching form at `https://github.com/svenbledt/plumb/issues/new/choose`.
