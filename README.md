<img src="assets/icon.svg" width="64" height="64" alt="">

# Code Creater

A browser app where you can **build programs with blocks**, **write real code**, **drive a robot**, and get help from an **AI coding helper**.

## Features

- **🧩 Blocks**: drag-and-drop block coding (Blockly). Robot categories (**Movement, Sensors, Lights & Sound, Pen, Timing**) plus Logic, Loops, Math, Text, Lists, Variables and Functions.
- **Blocks → code**: the side panel shows your blocks as **JavaScript** or **Python** as you build. **Open in Code editor →** carries the code over so you can keep writing by hand.
- **⌨️ Code**: a syntax-highlighted editor with examples, Copy and Download.
- **🤖 Robot arena**: a simulated robot with a black line to follow, boxes to avoid, a pen to draw with, a light, a buzzer, and live sensor readouts. The same commands work in blocks, JavaScript (`robot.turnLeft(90)`) and Python (`robot.turn_left(90)`).
- **✨ AI helper**: asks what you want to make, builds it as blocks or code, **runs it to check it works**, and explains it. When a run fails, **Ask AI to fix this** sends the error straight to it.
  - On the claude.ai version it uses Claude directly.
  - Anywhere else, each person adds their own Anthropic API key (🔑 button). The key stays in their browser and is sent only to Anthropic.
- **▶ Run**: JavaScript runs in a Web Worker. Python runs in the browser through Pyodide (the first run downloads it). Runaway loops are stopped after 10 s, and robot programs after 5 minutes of animation.
- Your blocks and code are saved in the browser automatically.

## Run it

No build step. Open `index.html` in a browser, or serve the folder:

```sh
npx serve .
```

## Files

- `index.html`: page layout and CDN libraries (Blockly 11.2.1, CodeMirror 5.65.16, Pyodide 0.26.4)
- `styles.css`: dark theme and layout
- `robot.js`: robot world, simulator, robot blocks and the animated stage
- `app.js`: block workspace, code generation, editor, and the code runners
- `ai.js`: the AI helper chat and the tools it uses (read, write, build blocks, run)
- `media/`: Blockly's icons and sounds, kept locally so they load anywhere
