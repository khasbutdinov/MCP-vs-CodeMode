# Did splitting the work help?

I gave one AI agent access to 32 tools. Then I gave the same model five specialists and let a coordinator delegate through A2A.

Both setups used MCP. I wanted to know when the extra coordination was worth paying for.

I tried four questions in two domains, release management and customer renewals. Each domain had a pair of tasks. First, collect three independent lists. Then, use the same sources and filters to make a decision across records.

Each question ran four times per setup. I reversed the order for half the runs and checked every structured answer against a fixed reference.

Here’s where the difference showed up.

- Independent lists. The team got 4 of 8 right. The single agent got 0 of 8.
- Decisions across records. The team got 2 of 8 right. The single agent got 3 of 8.

On the list tasks, each additional correct answer cost about 1.7 cents in extra model usage with the observed cache hits. The median response took 1.7 seconds longer.

One result keeps me cautious. Both setups missed every attempt at selecting customers with exactly two risk signals and summing their monthly revenue. They each contacted all three systems.

My next question is whether I can predict the value of delegation by looking at how much work each specialist can finish independently.

This was a small pilot with four distinct questions, real GPT-5.4 mini requests and synthetic business records. I tested one implementation of each architecture. I’d like to see how the result holds up on fresh tasks.

Where have you seen specialist agents earn their extra calls?
