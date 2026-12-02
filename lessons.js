const course = [
  ["Foundation", [
    ["prompt","The prompt","Give your shell a starting point. Print a prompt and make sure it appears before you wait for input.",
      "Print a prompt to standard output, then wait for one line from ~stdin~. You can use ~fgets()~ or ~getline()~ and ignore the line for now.","$ ",
      ["Print a dollar sign followed by one space, with no newline.","Show the prompt once, then wait for input before printing anything else.","Accept a line, then return status zero when input closes."],
      ["Where to print the prompt|Use standard output so programs that capture your shell can see the same prompt as a terminal user.","Read a line and handle EOF|Check what the read returns. ~fgets()~ returns ~NULL~ at EOF. If you use ~getline()~, check for ~-1~ and free its buffer before exiting.","Make the prompt appear immediately|A prompt has no newline. Call ~fflush(stdout)~ before the blocking read."]],
    ["input","Read a line","Turn a line of input into a useful shell response.",
      "Read a whole line, trim its trailing newline, and report an unknown command. An empty line should have no diagnostic.","$ tidepool\n"+"tidepool: command not found\n$ ",
      ["Unknown commands produce a diagnostic containing the command name.","Respond with one line. The response includes no extra embedded newline.","A blank line produces no diagnostic."],
      ["Look at getline's return value|The byte count includes the line ending when there is one.","Remove one delimiter|If the last byte read is ~'\\n'~, replace it with ~'\\0'~ before formatting output.","Keep empty input out of dispatch|Check for an empty string after trimming. A leading newline can become an empty command."]],
    ["repl","The REPL","Keep the shell alive across commands and close cleanly at EOF.",
      "Repeat prompt, read, and dispatch. With a pipe connected to input, the prompt must still be visible. Return status zero at clean EOF.","$ tidepool\ntidepool: command not found\n$ starlake\nstarlake: command not found\n$ ",
      ["Respond to two commands in the same process.","Print a new prompt after each command.","Exit successfully when input closes."],
      ["Let the read drive the loop|Prompt, flush, and then check the result of the read.","Reuse the allocation|Keep the line pointer and capacity outside the loop.","Distinguish read failure from EOF|Use ~feof(stdin)~ and ~ferror(stdin)~ when choosing a return status."]],
    ["exit","Exit status","Let a builtin end the shell and choose its process status.",
      "Implement ~exit~ and ~exit N~. A bare ~exit~ returns zero in this workshop. A numeric argument such as ~7~ becomes the shell's exit status.","$ exit 7",
      ["A bare exit ends the shell with status zero.","An explicit exit 7 returns status seven.","No subsequent command runs after exit."],
      ["Dispatch locally|Handle exit before searching for external commands.","Read a number|Use ~strtol()~ so you can detect a missing or malformed number.","Leave through cleanup|Return a flag and status from dispatch if the main loop owns allocated memory."]],
    ["builtins","Echo and type","Introduce builtin dispatch and make it observable.",
      "Implement ~echo~ and ~type~. Echo joins arguments with a single space and writes a newline. Type prints ~NAME is a shell builtin~ for shell builtins and ~NAME: not found~ otherwise.","$ echo tide pool\ntide pool\n$ type echo\necho is a shell builtin",
      ["Echo prints all supplied words in order.","Type recognizes echo, exit, and type.","Type reports missing commands."],
      ["Keep command and arguments separate|Pass a token array and an argument count to your dispatcher.","Use a single builtin registry|Dispatch and type can consult the same table so they stay in sync.","Avoid a trailing separator|Print a space before each argument after the first. Print the newline even when there are no arguments."]],
    ["lookup","Find executables","Search PATH in order and report the executable you found.",
      "Extend ~type~ to find an executable in ~PATH~ when its name is absent from the builtin registry. Use the full path in ~NAME is PATH~.","$ type cat\ncat is /bin/cat",
      ["An executable in a later PATH directory is found.","A non-executable candidate does not hide a later executable.","Builtin names take precedence."],
      ["Borrowed environment strings|~getenv(\"PATH\")~ returns storage you should treat as read-only.","Check both type and access|A directory can pass ~access(path, X_OK)~. Check for a regular file with ~stat()~ as well.","Preserve search order|Visit PATH entries left to right and stop at the first suitable file."]],
    ["exec","Run a program","Launch an external program with its arguments and wait for it.",
      "Use a child process for external commands so the shell can accept another command after the program exits. Pass all arguments as an ~argv~ array.","$ printf '[%s]\\n' maple\n[maple]\n$ ",
      ["Launch programs found through PATH.","Pass arguments accurately and in order.","The child finishes before the next prompt appears."],
      ["Split the roles|~fork()~ returns zero in the child and the child PID in the parent.","Replace only the child|Use ~execvp(argv[0], argv)~ in the child. The final pointer must be ~NULL~.","Reap the specific child|Use ~waitpid(pid, &status, 0)~ in the parent. If exec returns in the child, handle failure and use ~_exit()~."]],
    ["navigation","Working directory","Implement navigation that persists between shell commands.",
      "Add ~pwd~ and ~cd~. Support absolute paths, relative paths, bare ~cd~, and the home shortcut shown below. A failed change preserves the current directory.","$ pwd\n/tmp/workshop\n$ cd sandbox\n$ pwd\n/tmp/workshop/sandbox\n$ cd ~",
      ["Print the current directory with pwd.","Support absolute and relative moves including the home shortcut.","Keep the current directory after a failed move and print a diagnostic."],
      ["Change the parent directory|Call ~chdir()~ in the shell process for standalone cd.","Use the environment for home|Read ~HOME~ when cd has no argument or its argument is a single tilde.","Check each syscall|A failed ~chdir()~ leaves the current directory unchanged. Surface the failing path to the user."]]
  ]],
  ["Parsing and processes", [
    ["quotes","Quoting and escapes","Keep spaces, empty arguments, and literal metacharacters intact.",
      "Write a lexer with unquoted, single-quoted, and double-quoted states. Single quotes are literal. Outside quotes, backslash escapes the next byte. Inside double quotes it escapes only dollar, backtick, double quote, backslash, and newline.","$ printf '<%s>\\n' 'a  b' \"\" c\\ d\n<a  b>\n<>\n<c d>",
      ["Preserve quoted spaces, escaped spaces, and empty arguments.","Concatenate adjacent quoted and unquoted fragments.","Apply backslash rules and allow a quoted executable path."],
      ["Track the mode explicitly|A space ends a token only in the unquoted state.","Track word presence separately|An empty quoted word is still an argument even if zero bytes were appended.","Finish a word at a separator|Closing a quote changes the mode. It does not end the word."]],
    ["redirect","Redirect output","Send stdout into a file by rewiring one descriptor.",
      "Implement ~>~ and ~1>~ for truncating stdout redirection, including when the operator touches a word. Apply redirection to builtins and external commands.","$ echo first > notes\n$ echo second 1>notes\n$ cat notes\nsecond",
      ["Create or truncate the file and write command stdout to it.","Recognize attached redirection syntax and descriptor 1.","Restore stdout after redirecting a builtin."],
      ["Lexer first|Recognize operators outside quotes before constructing argv.","Replace descriptor 1|Open with ~O_WRONLY | O_CREAT | O_TRUNC~, then ~dup2(fd, STDOUT_FILENO)~.","Save and restore builtin descriptors|For a parent-run builtin, flush, save stdout with ~dup()~, redirect, flush again, then restore with ~dup2()~."]],
    ["append","Stderr and append mode","Separate output streams and add to files without truncating them.",
      "Implement ~2>~, ~>>~, ~1>>~, and ~2>>~. A literal operator in quotes stays an argument.","$ echo alpha > ledger\n$ echo beta >> ledger\n$ cat ledger\nalpha\nbeta",
      ["Repeated >> and 1>> writes preserve earlier content.","Redirect only stderr with 2> and append stderr with 2>>.","Quoted operators are printed literally."],
      ["Use longest match|Recognize two greater-than characters before a single one.","Choose open flags by mode|Use ~O_APPEND~ for append and ~O_TRUNC~ for overwrite.","Treat streams independently|An operator with a leading 2 maps to ~STDERR_FILENO~. Stdout should still reach its original destination."]],
    ["pipe","Two-command pipelines","Connect one program’s stdout to another’s stdin.",
      "Implement a single unquoted ~|~. Start both commands before waiting. A builtin should work on either side of the pipe as long as its own behavior makes sense there.","$ echo shellworks | tr a-z A-Z\nSHELLWORKS",
      ["An external pair transfers bytes through the pipe.","A builtin can write into a pipe.","A large transfer finishes without waiting forever."],
      ["Picture the endpoints|~pipe(fds)~ gives you a read end at index zero and a write end at index one.","Wire up both children|Use ~dup2()~ in each child, then close both original endpoints after duplication.","Close the parent's ends before waiting|Any remaining writer keeps the reader from seeing EOF. Fork both commands before any blocking wait."]],
    ["pipeline","Pipeline chains","Extend descriptor wiring to any number of commands.",
      "Split a pipeline into stages and connect each stage to its neighbors. Redirection on the last stage should still work.","$ echo river | tr a-z A-Z | cut -c 1-3 > out\n$ cat out\nRIV",
      ["Run a pipeline with three or more stages.","Handle a builtin at the start of a longer pipeline.","Apply output redirection on the final command."],
      ["Carry the previous read end|Each stage needs at most the previous read endpoint and the next pipe's write endpoint.","Apply explicit redirections after pipe wiring|Doing so lets a command redirect one of its pipe-connected streams.","Save every PID you create|After launching all stages and closing parent descriptors, reap each child."]],
    ["background","Background execution","Return a prompt while a child continues running.",
      "Recognize a trailing unquoted ~&~. Start the child without blocking the shell, let it inherit output, and add a ~jobs~ builtin that lists running jobs as ~[N] Running COMMAND~. An empty job list prints nothing.","$ sleep 2 &\n$ jobs\n[1] Running sleep 2\n$ ",
      ["A trailing ampersand returns a prompt promptly.","Jobs lists running commands with distinct numeric identifiers.","A background child can still print output."],
      ["Store jobs in the parent|Keep a process ID, job ID, and display string for each job.","Distinguish wait modes|A foreground wait blocks. A background status check uses ~WNOHANG~.","Do not pass & in argv|Mark the command as background during parsing and remove the operator from the argument list."]],
    ["reap","Reap finished jobs","Keep the job list accurate after children exit.",
      "Sweep completed background children before a prompt and before listing jobs. When the whole table is empty, the next job may reuse ID 1.","$ sleep 1 &\n$ sleep 2\n$ jobs\n$ ",
      ["An exited background job is absent from jobs.","A completed job does not hide a still-running sibling.","The next first job reuses identifier 1 after the table becomes empty."],
      ["Poll for known children|Call ~waitpid(pid, &status, WNOHANG)~ for tracked background PIDs.","Check the result carefully|A positive return identifies a reaped child. Zero means it is still running.","Remove without skipping|When deleting from an array, revisit the index now occupied by the next record."]],
    ["variables","Shell variables","Store shell-local names and make individual values inspectable.",
      "Support ~declare NAME=value~ and ~declare -p NAME~. Print ~declare -- NAME=\"value\"~ for an existing name and a diagnostic with ~not found~ for an absent name. A leading digit makes a name invalid.","$ declare WORK=cedar\n$ declare -p WORK\ndeclare -- WORK=\"cedar\"",
      ["Store and inspect multiple variables independently.","Report missing names.","Reject names outside the identifier grammar."],
      ["Validate before storing|Allow a letter or underscore first, then letters, digits, or underscores.","Split at the first equals sign|The remaining bytes belong to the value, including further equals signs.","Own your strings|Duplicate names and values if your tokenizer reuses its input buffer."]]
  ]],
  ["Interactive shell", [
    ["expansion","Expand parameters","Replace variable references according to their quote context.",
      "Expand dollar-name and braced references from the local variable table, falling back to environment variables. Preserve literal references in single quotes and substitute an empty string for unset names. The workshop checks simple values and quoted empty expansions.","$ declare WOOD=cedar\n$ echo \"\${WOOD}-box\"\ncedar-box\n$ echo '$WOOD'\n$WOOD",
      ["Expand both ordinary and braced variable references.","Expand inside double quotes and leave single-quoted references literal.","Preserve a quoted empty argument after expansion."],
      ["Expand during word assembly|Save the quote mode at the dollar sign. Expansion is disabled in single quotes.","Read an identifier boundary|For unbraced names, consume letters, digits, and underscores up to the first separator.","Keep empty quoted fields|A word can be syntactically present even if its expanded value is empty."]],
    ["complete","Complete commands","Use Tab to complete a builtin or a command found in PATH.",
      "Complete the first word of the input line. Add a space after a unique full command name. On ambiguity extend to the longest common prefix, and list candidates on a repeated Tab. An unmatched prefix should stay intact.","$ ec<Tab>hi<Enter>\nhi",
      ["Complete a builtin and insert a trailing space.","Complete an executable from PATH.","Extend shared prefixes, show ambiguous candidates, and keep unmatched text intact."],
      ["Consider a line-editing library|GNU Readline can manage redraw, cursor movement, and completion callbacks.","Build a result set|Combine builtin names with executable entries from PATH and deduplicate identical strings.","Separate a match from a prefix|A partial common prefix should not receive a space. A unique complete command can."]],
    ["files","Complete paths","Complete file and directory arguments at the current cursor.",
      "After the first word, offer filesystem completions for the current argument. Support nested paths, append slash for directories, and add a space after a unique file.","$ cat journal/en<Tab><Enter>\nfield notes",
      ["Open a uniquely completed file and a nested file.","Add a slash after a completed directory so another component can be typed.","Complete a later argument and extend the common prefix for ambiguous files."],
      ["Separate directory and basename|Split the unfinished argument at its last slash and scan the specified directory.","Keep the typed prefix|When replacing the word, include the relative or absolute directory portion already on the line.","Use the current argument|Do not assume the second word is the only pathname. Look at the token that contains the cursor."]],
    ["custom","Programmable completion","Let a command register its own external completion provider.",
      "Support ~complete -C PROVIDER COMMAND~, ~complete -p COMMAND~, and ~complete -r COMMAND~. On Tab, invoke the provider with command name, current word, and previous word. Set ~COMP_LINE~ and zero-based byte offset ~COMP_POINT~. Read one candidate per output line.","$ complete -C regions deploy\n$ deploy no<Tab>\n$ deploy north ",
      ["Register, inspect, and remove a completion provider.","A provider can complete a word using its arguments and environment.","Multiple candidates share the normal prefix behavior and empty results preserve input."],
      ["Store one record per command|Keep the completion map separate from the lexer and command execution.","Capture provider output|Run the provider as its own process and read stdout through a pipe. Keep the shell's input available for editing.","Reuse match handling|Use the same longest-prefix and candidate-display path for provider results."]],
    ["history","List command history","Keep a numbered record of submitted commands.",
      "Record each non-empty submitted line, including the ~history~ invocation. Implement ~history~ and ~history N~ for the last N entries, retaining original sequence numbers.","$ echo pine\npine\n$ history 2\n    1  echo pine\n    2  history 2",
      ["History shows earlier commands and the current invocation.","history N displays only the newest N lines.","Retain entry numbers when showing a limited view."],
      ["Append before dispatch|The current history command should be present when it lists the entries.","Retain raw input|A history entry should preserve quoting and internal spaces.","Calculate the starting index|For N entries begin at max of zero and count minus N, with display numbering starting at one."]],
    ["recall","Recall and edit history","Use Up and Down to revisit commands during terminal input.",
      "Support Up and Down arrow navigation. Pressing Enter runs the recalled line. Returning past the newest recalled entry restores the draft text.","$ echo amber\namber\n$ <Up><Enter>\namber",
      ["Up recalls the newest command and Enter executes it.","Down moves toward newer entries.","Returning to the end of history restores the unfinished input."],
      ["Use the line editor’s history integration|If using Readline, submit non-empty lines with ~add_history()~.","Keep a separate draft|When implementing manually, save the current line before the first Up.","Test on a terminal|Arrow keys send escape sequences. Pipes do not behave like interactive line editors."]],
    ["history-file","Read, write, and append history","Move history between the current session and a text file.",
      "Implement ~history -r FILE~, ~history -w FILE~, and ~history -a FILE~. Read appends the file’s lines to memory, write rewrites the file, and append saves this session’s unsaved commands. This workshop checks that two append operations preserve existing lines without duplicating entries.","$ history -r commands.txt\n$ history -w backup.txt\n$ history -a commands.txt",
      ["Read stored commands and show them in history.","Write current commands to a fresh file.","Append without truncation or duplication on the next append."],
      ["Define file format as plain lines|Keep one command per line and trim the file delimiter on read.","Track which records were typed here|Imported entries should not be appended back to the same file just because they occupy later indexes.","Update the saved boundary after success|If opening or writing fails, keep unsaved records eligible for a later retry."]],
    ["persist","Persist history across sessions","Use HISTFILE to keep command history between shell invocations.",
      "Read history from the file named by ~HISTFILE~ on startup. Append new lines at normal exit without re-appending imported entries. Preserve unrelated lines another session added while this shell was running.","$ echo reusable\nreusable\n$ exit",
      ["Read earlier lines at startup when HISTFILE is set.","At normal exit save newly entered commands.","Preserve externally appended entries and avoid duplicate imports."],
      ["Reuse your explicit history I/O|Startup and shutdown can call the same primitives as the history builtin.","Open for append on exit|This preserves lines added since startup by another process.","Keep a record of each entry's origin|Only session entries that have not yet been committed need writing."]],
    ["robust","Integration and error recovery","Give the finished shell a final pass at feature boundaries.",
      "Recover from an unterminated quote or a missing redirect target. Emit a diagnostic and continue to the next prompt. Then test quoting, expansion, redirection, and pipelines together.","$ echo 'unterminated\nsyntax error: unterminated quote\n$ echo recovered\nrecovered",
      ["Reject an unfinished quote before running the command.","Reject a redirection with no destination and keep the shell alive.","Quoted expansion, a pipeline, and output redirection work together."],
      ["Separate parsing from execution|Validate the whole command before opening files or forking.","Use one cleanup path for malformed input|Free any allocations owned by a partial pipeline before reading another line.","Try a cross-feature case|A quoted pipe character is data. An unquoted one should still split commands on the same line."]]
  ]]
];

// Check titles mirror the executable suite in check.py.
const checkCases = {
  "prompt": [
    "Exact prompt bytes",
    "Prompt before input on a terminal",
    "Accept a line and exit at EOF"
  ],
  "input": [
    "Unknown command includes its name",
    "Strip the input newline",
    "Blank line is quiet"
  ],
  "repl": [
    "Two commands, one process",
    "Prompt after each command",
    "Clean EOF"
  ],
  "exit": [
    "Bare exit returns zero",
    "Numeric exit status",
    "Commands after exit do not run"
  ],
  "builtins": [
    "Echo spacing and arguments",
    "Builtin registry",
    "Type reports a missing command"
  ],
  "lookup": [
    "Search PATH from left to right",
    "Skip a non-executable candidate",
    "Builtin takes precedence"
  ],
  "exec": [
    "Run a fixture from PATH",
    "Preserve argv order",
    "Wait before printing the next prompt"
  ],
  "navigation": [
    "Pwd and absolute navigation",
    "Relative navigation and home",
    "Failed cd preserves the directory"
  ],
  "quotes": [
    "Preserve spaces, empty words, and joined fragments",
    "Single and double quote escape rules",
    "Run a quoted executable path"
  ],
  "redirect": [
    "Create and truncate output",
    "Attached stdout redirect",
    "Restore stdout and redirect an external command"
  ],
  "append": [
    "Append stdout using both spellings",
    "Redirect and append stderr only",
    "Quoted operators stay literal"
  ],
  "pipe": [
    "External pipeline",
    "Builtin pipeline",
    "Transfer more than a pipe buffer"
  ],
  "pipeline": [
    "Four external stages",
    "Builtin starts a chain",
    "Redirect the last stage"
  ],
  "background": [
    "Return without waiting for sleep",
    "List distinct running jobs",
    "Background output remains visible"
  ],
  "reap": [
    "Remove a finished job",
    "Leave a running sibling in the list",
    "Reuse the first identifier"
  ],
  "variables": [
    "Store and inspect two names",
    "Report a missing name",
    "Reject an invalid identifier"
  ],
  "expansion": [
    "Read local and environment values",
    "Respect the quote mode",
    "Keep a quoted empty argument"
  ],
  "complete": [
    "Complete a builtin",
    "Complete an executable from PATH",
    "Ambiguity and unmatched input"
  ],
  "files": [
    "Complete a file",
    "Complete a directory then a nested file",
    "Complete a later argument and a common prefix"
  ],
  "custom": [
    "Register, inspect, and remove a provider",
    "Provider receives arguments and cursor context",
    "Common prefix and no matches"
  ],
  "history": [
    "List raw entries and the invocation",
    "Limit the list",
    "Retain sequence numbers"
  ],
  "recall": [
    "Up recalls and executes the newest command",
    "Down moves toward newer entries",
    "Down restores the draft"
  ],
  "history-file": [
    "Read a saved line",
    "Write a history file",
    "Append twice without duplicates"
  ],
  "persist": [
    "Read HISTFILE on startup",
    "Save newly entered commands at exit",
    "Preserve entries appended by another process"
  ],
  "robust": [
    "Recover from an unfinished quote",
    "Recover from a missing redirect target",
    "Combine quoting, expansion, pipes and redirection"
  ]
};

const referenceSolutions = {
  prompt: {
    note: "Flush the prompt before reading. This first lesson only needs one read, so it can return without processing the line.",
    code: `#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>

int main(void)
{
    char *line = NULL;
    size_t capacity = 0;

    if (fputs("$ ", stdout) == EOF ||
        fflush(stdout) == EOF) {
        return 1;
    }

    int failed = getline(&line, &capacity, stdin) < 0 && !feof(stdin);
    free(line);
    return failed ? 1 : 0;
}`
  }
};
