import { connection } from "next/server";

export async function demoEnvironmentLabel(): Promise<string> {
  await connection();
  switch (process.env.DEMO_ENVIRONMENT) {
    case "local":
      return "Ambiente local";
    case "aws":
      return "Ambiente AWS";
    default:
      return "Ambiente não configurado";
  }
}
