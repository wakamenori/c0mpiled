import { Container } from "@cloudflare/containers";

export class SandboxContainer extends Container {
  override defaultPort = 8080;
  override sleepAfter = "20m";

  override onStart(): void {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        component: "sandbox-container",
        event: "container_started",
        port: this.defaultPort,
      }),
    );
  }

  override onStop(params: { exitCode: number; reason: string }): void {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        component: "sandbox-container",
        event: "container_stopped",
        exitCode: params.exitCode,
        reason: params.reason,
      }),
    );
  }

  override onError(error: unknown): void {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        component: "sandbox-container",
        event: "container_error",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  }
}
