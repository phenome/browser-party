interface ImportMetaEnv {
  /** The public key of a PurrNet project (pk_pub_...). Rooms need it anywhere but on the dev server. .env.production has it. */
  readonly VITE_PURRNET_KEY?: string;
  /** Another relay to meet through, like ws://192.168.1.20:5280. Goes with HOSTING "player-hosted". */
  readonly VITE_RELAY?: string;
}
