import { readFileSync, writeFileSync } from 'node:fs';

function artifact(path) {
  return JSON.parse(readFileSync(new URL('../out/' + path, import.meta.url), 'utf8')).abi;
}

const market = artifact('TukarSlot.sol/TukarSlot.json');
const token = artifact('MockTUSD8.sol/MockTUSD8.json').filter(
  entry => ['balanceOf', 'allowance', 'approve', 'decimals', 'Approval'].includes(entry.name),
);
writeFileSync(
  new URL('./src/abi.ts', import.meta.url),
  '// Dibuat oleh npm run abi:sync dari artefak Foundry.\n' +
    'export const marketAbi = ' + JSON.stringify(market, null, 2) + ' as const;\n\n' +
    'export const tokenAbi = ' + JSON.stringify(token, null, 2) + ' as const;\n',
);
