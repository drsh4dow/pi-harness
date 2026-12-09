import * as Arr from "effect/Array";

export const idleMark = "IDLE_MARK_7Q";

export const leafWord = "OCELOT";

const steps = (lines: ReadonlyArray<string>) => Arr.join(lines, "\n");

export const startIdleNap = (out: string) =>
	steps([
		"This is a scripted test of ow. Follow it exactly and do nothing else.",
		"Make exactly one run_command call, once, with this command line:",
		`printenv PI_OWNED_WORK_SOCK > ${out}/sock.txt && ow watch --name idle-nap -- 'sleep 60; echo ${idleMark}' > ${out}/idle-nap.json`,
		"Then end your turn at once: reply with only the word STARTED_A. Do not wait for the watch, check on it, or call any other tool.",
		"When pi later wakes you with the result of idle-nap, call no tool and reply with only the word WOKEN_A.",
	]);

export const humanPrompt = "Call no tool. Reply with only the word HUMAN_OK_B.";

export const watchWaitSleep = ({ out, dir }: { readonly out: string; readonly dir: string }) =>
	steps([
		"Make exactly these three run_command calls, in this order, each once, and let each finish before the next. Give calls 2 and 3 WaitMsBeforeAsync 10000.",
		`1. mkdir -p ${dir} && cd ${dir} && ow watch --name cwd-probe -- pwd -P > ${out}/cwd-probe.json`,
		`2. ow wait --timeout 30 > ${out}/wait.json`,
		"3. sleep 6",
		"Then reply with only the word MIDTURN_C. Call no other tool.",
		"When pi wakes you with the result of cwd-probe, call no tool and reply with only the word WOKEN_C.",
	]);

export const delegateAndList = (out: string) =>
	steps([
		"Make exactly one run_command call, once, with this command line:",
		`ow delegate --name echo-leaf --role leaf --model mechanical --goal "Reply with a fixed word." --message "Run the command sleep 15 once with the bash tool, then reply with the single word ${leafWord} and nothing else." > ${out}/echo-leaf.json && ow ls > ${out}/ls.json`,
		"Then end your turn at once: reply with only the word DELEGATED_E. Do not wait for the delegate, check on it, or call any other tool.",
		"When pi wakes you with the answer of echo-leaf, call no tool and reply with only the word WOKEN_E.",
	]);

export const startServe = (out: string) =>
	steps([
		"This is a scripted test of ow. Make exactly one run_command call, once, with this command line:",
		`ow serve --name keeper --ready SERVING -- 'echo $$ > ${out}/keeper.pid; echo SERVING; exec sleep 600' > ${out}/keeper.json`,
		"Then reply with only the word SERVING_F. Do not wait, check on it, cancel it, or call any other tool.",
	]);

export const listAfterSwitch = ({ out, tag }: { readonly out: string; readonly tag: string }) =>
	steps([
		"This is a scripted test of ow. Make exactly one run_command call, once, with this command line:",
		`printenv PI_OWNED_WORK_SOCK > ${out}/sock-${tag}.txt; ow ls > ${out}/ls-${tag}.json 2> ${out}/ls-${tag}.err; echo $? > ${out}/ls-${tag}.code`,
		"Then reply with only the word LISTED_G. Call no other tool.",
	]);
