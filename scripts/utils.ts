import { spawn } from "node:child_process";

export function executeCommand(
  command: string,
  args: string[] = []
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject); // spawn failed outright (e.g. command not found)
    child.on("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Command failed: ${command} ${args.join(" ")} — ` +
              (signal ? `terminated by signal ${signal}` : `exit code ${code}`)
          )
        );
      }
    });
  });
}
