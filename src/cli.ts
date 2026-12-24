export const HELP = `PRWatch reviews your new pull requests with your own AI agent.

Start here
  prw                    Choose repos and an agent
  prw daemon             Start the watcher

More
  prw dashboard          Open the dashboard in your browser
  prw service install    Start the watcher now and at login
  prw service uninstall  Stop it
  prw --version          Show the version
  prw --help             Show this help
`;

export const wantsHelp = (args: string[]) =>
  args[0] === 'help' || args.includes('--help') || args.includes('-h');

export const unknownCommand = (args: string[]) => `Unknown command: prw ${args.join(' ')}\n\n${HELP}`;
