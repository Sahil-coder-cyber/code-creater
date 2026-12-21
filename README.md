<img src="assets/icon.svg" width="64" height="64" alt="">

# Code Creater

A browser app for making things with code: **drive a robot** with blocks or real code, and **build websites and apps with an AI**.

## Pages

- **🏠 Home**: type an idea ("a robot that dances", "a quiz about animals") and it opens the right studio with the AI already working on it. Also quick ideas and recent projects.
- **🔌 Hardware coding**: block coding (Blockly) for a simulated robot, plus a Circuit & parts board with about 80 real electronics parts (Arduino, ESP32, Pico, micro:bit, Raspberry Pi, breadboards, sensors, motors, displays, chips) that you place and wire together.
  - Robot block categories: **Events** (*when ▶ Run is clicked*, *when robot bumps*), **Movement**, **Sensors**, **Lights & Sound**, **Pen**, **Control & Timing** (*forever*, *repeat until*, *wait until*, *timer*, *stop*…), plus Logic, Loops, Math, Text, Lists, Variables and Functions.
  - Blocks become **JavaScript** or **Python** as you build, and **Open in Code editor →** lets you keep going by hand.
  - The robot sends short messages to a **message feed** (bumps, *send message* blocks, "All done!").
  - An **AI helper** builds blocks or code, runs them to check they work, and fixes errors.
- **💻 App Studio**: a small AI app builder. Describe an app, and the AI writes `index.html`, `style.css` and `script.js`, tests them in the **live preview** (it reads the console errors and the page's text) and fixes what's broken. Edit the files yourself too, switch to a phone-sized preview, or download the app as one HTML file.
- **📁 Projects**: every robot and app project, with open, rename, duplicate, delete, export and import.
- **⚙️ Settings**: theme, text and block size, robot speed, sounds and messages, how the AI talks, and the AI key.

## The AI helper

- On the claude.ai version it uses Claude directly.
- Anywhere else, each person adds their own Anthropic API key in Settings. The key stays in their browser and is sent only to Anthropic.

## Run it

No build step. Open `index.html` in a browser, or serve the folder:

```sh
npx serve .
```

## Files

- `index.html`: all five pages and the CDN libraries (Blockly 11.2.1, CodeMirror 5.65.16, Pyodide 0.26.4)
- `styles.css`: dark and light themes, layout
- `core.js`: settings, saved projects, page switching, dialogs, downloads
- `circuit.js`: parts library and circuit board (placing, wiring, breadboard connections)
- `circuitsim.js`: runs the circuit (electricity, LEDs, motors, sensors) and the Arduino code on the board
- `circuitpy.js`: runs Python for Raspberry Pi (RPi.GPIO, gpiozero), Pico and ESP32 (MicroPython) in the circuit
- `circuit-art.js`: realistic drawings of the circuit parts
- `arduino-blocks.js`: Tinkercad-style Arduino blocks for Circuit mode
- `robot.js`: robot world, simulator, robot blocks and the animated arena
- `ai.js`: the shared AI chat (Claude on claude.ai, or the visitor's API key elsewhere)
- `hardware.js`: Hardware coding page (blocks, editor, code runners, robot AI tools)
- `studio.js`: App Studio page (files, live preview, app-builder AI tools)
- `pages.js`: Home, Projects and Settings pages
- `media/`: Blockly's icons and sounds, kept locally so they load anywhere
