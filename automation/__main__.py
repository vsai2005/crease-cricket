"""Run the development control room with python -m automation."""

import argparse
import json
import sys
from pathlib import Path

from . import processes
from .controller import Controller
from .dashboard import Dashboard
from .state import BusyError, exclusive


def main():
    parser = argparse.ArgumentParser(description="Local cricket development controller")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("status", "probe", "pause", "resume", "stop"):
        commands.add_parser(name)
    for name in ("enqueue", "prompt", "integrate", "stop-task", "restart-task", "reopen-task"):
        commands.add_parser(name).add_argument("task")
    commands.add_parser("verify").add_argument("gate", choices=("0", "1", "2", "3", "4"))
    human = commands.add_parser("record-live-camera", help="record a human's real webcam observation")
    human.add_argument("evidence", type=Path)
    commands.add_parser("log").add_argument("attempt", type=int)
    run = commands.add_parser("run")
    run.add_argument("--max-tasks", type=int, choices=range(1, 11), default=1)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, choices=range(1024, 65536), default=8765, metavar="PORT")
    serve.add_argument("--open", action="store_true", help="open the dashboard in the default browser")
    serve.add_argument("--game", action="store_true", help="start the local Vite game alongside the dashboard")
    options = parser.parse_args()
    try:
        controller = Controller()
        command = options.command
        if command == "status":
            print(json.dumps({**controller.snapshot(), "hardware": processes.hardware()}, ensure_ascii=True, indent=2))
        elif command == "probe":
            print(json.dumps(controller.probe(), ensure_ascii=True, indent=2))
        elif command in {"pause", "resume", "stop"}:
            mode = {"pause": "paused", "resume": "running", "stop": "stopped"}[command]
            controller.state.control(mode)
            print(f"Queue {mode}")
        elif command == "enqueue":
            controller.state.enqueue(options.task)
            print(f"Queued {options.task}")
        elif command == "stop-task":
            controller.state.hold(options.task)
            print(f"Requested stop for {options.task}")
        elif command == "restart-task":
            controller.state.restart(options.task)
            print(f"Restarted {options.task}")
        elif command == "reopen-task":
            controller.state.reopen(options.task, "operator recovery after controller faults")
            print(f"Reopened {options.task}")
        elif command == "prompt":
            print(controller.prompt(options.task), end="")
        elif command == "log":
            print(controller.log(options.attempt), end="")
        elif command == "integrate":
            controller.integrate(options.task)
            print(f"Integrated {options.task}")
        elif command == "verify":
            return 0 if controller.verify_gate(options.gate) else 1
        elif command == "record-live-camera":
            controller.record_live_gate(options.evidence)
            print("Recorded the supplied human webcam observation for gate 2")
        elif command == "run":
            count = controller.run(options.max_tasks)
            print(f"Started {count} bounded attempt(s) · queue {controller.state.mode()}")
        elif command == "serve":
            with exclusive(controller.runs / "dashboard.lock"):
                Dashboard(controller, options.port).serve(options.open, options.game)
    except KeyboardInterrupt:
        return 130
    except (BusyError, OSError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
