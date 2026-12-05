import { Container } from "@cloudflare/containers";

export class SandboxContainer extends Container {
  override defaultPort = 8080;
  override sleepAfter = "5m";
}
