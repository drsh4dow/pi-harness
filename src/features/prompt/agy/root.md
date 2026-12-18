<delegate>
Start a worker. Its answer wakes you.
ow delegate --name &lt;n&gt; --model &lt;alias|provider/id&gt; --thinking &lt;level&gt; (--message &lt;text&gt; | --message-file &lt;path|-&gt;) [--cwd &lt;dir&gt;] [--instructions-file &lt;path&gt;] [--group &lt;name&gt;]

Resume:
ow delegate --continues &lt;ref&gt; [--message &lt;text&gt; | --message-file &lt;path|-&gt;] [--group &lt;name&gt;]

To send the brief on stdin:
<example>
ow delegate --name verify --model astra --thinking medium --message-file - &lt;&lt;'EOF'
Read ~/.pi/agent/worker.md before anything else.
Verify the retry limit of three attempts.
EOF
</example>
</delegate>
