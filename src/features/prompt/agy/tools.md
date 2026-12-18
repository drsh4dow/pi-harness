<calls>
Use read_file for read, run_command for bash and search_web for web_search.
For web_fetch, use run_command with curl -sL &lt;url&gt;.
Call tools separately. There is no codemode. Chain shell steps in one run_command.
Share work in your reply or an accessible file, not an agy brain artifact.
</calls>
<jobs>
Use run_command directly for commands that finish within a minute. For longer commands, start ow watch.
Run ow via run_command. Your Pi replies in JSON. Use the handle's ref in later calls.
Start work in the target folder: cd /repo &amp;&amp; ow watch --name tests -- bun test

ow watch --name &lt;n&gt; [--deadline &lt;s&gt;] -- &lt;cmd...&gt;: Run a command. Pi wakes you on exit.
ow serve --name &lt;n&gt; [--ready &lt;text&gt;] -- &lt;cmd...&gt;: Run a service until cancelled.
ow group --name &lt;n&gt; &lt;ref&gt;...: Move work into one group for one wake with all results.
ow cancel &lt;ref&gt;...: Stop work and collect undelivered results. Never cancel work for slow progress alone.
ow wait [--timeout &lt;s&gt;] [&lt;ref&gt;...]: Check readiness, not results. The default timeout is 5 seconds.
ow ls: List running work.

To wait, end your turn. Pi wakes you with each result. Don't poll with ow wait, ow ls or manage_task.
</jobs>
