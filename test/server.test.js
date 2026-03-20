const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeTournament, createDateRange, isFinalStatus } = require('../server');

test('createDateRange covers the tournament window', () => {
  const dates = createDateRange(2026);
  assert.equal(dates[0].key, '2026-03-16');
  assert.equal(dates.at(-1).key, '2026-04-08');
  assert.ok(dates.length > 20);
});

test('isFinalStatus recognizes final game states', () => {
  assert.equal(isFinalStatus({ gameState: 'final' }), true);
  assert.equal(isFinalStatus({ status: 'Final/OT' }), true);
  assert.equal(isFinalStatus({ gameStateString: 'scheduled' }), false);
});

test('summarizeTournament keeps only teams still alive', () => {
  const payload = summarizeTournament([
    {
      _scoreboardDate: '2026-03-20',
      games: [
        {
          bracketRound: 'First Round',
          gameState: 'final',
          away: { names: { short: 'SIU Edwardsville' }, seed: '16', score: '58' },
          home: { names: { short: 'Duke' }, seed: '1', score: '83' },
        },
        {
          bracketRound: 'First Round',
          gameState: 'final',
          away: { names: { short: 'Bryant' }, seed: '16', score: '61' },
          home: { names: { short: 'Houston' }, seed: '1', score: '82' },
        },
      ],
    },
    {
      _scoreboardDate: '2026-03-21',
      games: [
        {
          bracketRound: 'First Round',
          gameState: 'scheduled',
          away: { names: { short: 'Drake' }, seed: '12', score: '' },
          home: { names: { short: 'Kansas' }, seed: '5', score: '' },
        },
      ],
    },
  ]);

  assert.deepEqual(
    payload.availableTeams.map((team) => team.name),
    ['Drake', 'Duke', 'Houston', 'Kansas']
  );
  assert.equal(payload.teamStatus['SIU Edwardsville'].latestResult, 'lost');
  assert.equal(payload.teamStatus.Duke.latestResult, 'won');
  assert.equal(payload.games.length, 3);
});
