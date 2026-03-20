const STORAGE_KEY = 'mm-survivor-pool-entries-v1';

const state = {
  tournament: null,
  previewPicks: [],
  entries: loadEntries(),
};

const elements = {
  dataStatus: document.getElementById('data-status'),
  teamSelect: document.getElementById('team-select'),
  teamOptions: document.getElementById('team-options'),
  addPick: document.getElementById('add-pick'),
  submitEntry: document.getElementById('submit-entry'),
  previewEmpty: document.getElementById('preview-empty'),
  previewList: document.getElementById('preview-list'),
  previewTemplate: document.getElementById('preview-item-template'),
  entrantName: document.getElementById('entrant-name'),
  buyBack: document.getElementById('buy-back'),
  duplicateWarning: document.getElementById('duplicate-warning'),
  masterListEmpty: document.getElementById('master-list-empty'),
  masterListGroups: document.getElementById('master-list-groups'),
  jumpMasterList: document.getElementById('jump-master-list'),
  refreshData: document.getElementById('refresh-data'),
};

function loadEntries() {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
  } catch (error) {
    return [];
  }
}

function saveEntries() {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.entries));
}

async function fetchTournament() {
  elements.dataStatus.textContent = 'Loading the latest official NCAA tournament teams…';

  try {
    const response = await fetch('/api/tournament', { cache: 'no-store' });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.details || payload.message || 'Unknown error');
    }

    state.tournament = payload;
    renderTournament();
    renderMasterList();

    const updated = new Date(payload.updatedAt).toLocaleString();
    const mode = payload.source === 'mock' ? 'mock preview mode' : 'live NCAA scoreboard mode';
    elements.dataStatus.textContent = `Showing ${payload.availableTeams.length} teams still alive. Updated ${updated} (${mode}).`;
  } catch (error) {
    state.tournament = null;
    elements.teamSelect.innerHTML = '<option value="">Unable to load teams</option>';
    elements.teamOptions.innerHTML = '';
    elements.dataStatus.textContent = `Unable to load NCAA tournament data: ${error.message}`;
  }
}

function renderTournament() {
  const teams = state.tournament?.availableTeams || [];
  elements.teamSelect.innerHTML = '<option value="">Select a team</option>';
  elements.teamOptions.innerHTML = '';

  for (const team of teams) {
    const option = document.createElement('option');
    option.value = team.name;
    option.textContent = team.seed ? `#${team.seed} ${team.name}` : team.name;
    elements.teamSelect.appendChild(option);

    const pill = document.createElement('div');
    pill.className = 'team-pill';
    pill.innerHTML = `
      <div>
        <strong>${team.name}</strong>
        <div class="meta-row">${team.seed ? `Seed ${team.seed}` : 'Seed TBD'}</div>
      </div>
      <span class="pick-badge pending">Alive</span>
    `;
    elements.teamOptions.appendChild(pill);
  }
}

function getDuplicateTeamsForEntrant(entrantName, teamNames) {
  if (!entrantName) {
    return [];
  }

  const previousTeams = state.entries
    .filter((entry) => entry.entrantName.toLowerCase() === entrantName.toLowerCase())
    .flatMap((entry) => entry.picks.map((pick) => pick.team));

  return teamNames.filter((team) => previousTeams.includes(team));
}

function renderDuplicateWarning() {
  const entrantName = elements.entrantName.value.trim();
  const duplicates = getDuplicateTeamsForEntrant(entrantName, state.previewPicks.map((pick) => pick.team));

  if (!duplicates.length) {
    elements.duplicateWarning.classList.add('hidden');
    elements.duplicateWarning.textContent = '';
    return duplicates;
  }

  elements.duplicateWarning.classList.remove('hidden');
  elements.duplicateWarning.textContent = `Warning: ${entrantName} has already used ${duplicates.join(', ')} in a prior entry. They will still get a confirmation prompt before submission.`;
  return duplicates;
}

function renderPreview() {
  elements.previewList.innerHTML = '';
  const hasPicks = state.previewPicks.length > 0;
  elements.previewEmpty.classList.toggle('hidden', hasPicks);
  elements.submitEntry.disabled = !hasPicks;

  renderDuplicateWarning();

  for (const pick of state.previewPicks) {
    const fragment = elements.previewTemplate.content.cloneNode(true);
    fragment.querySelector('.preview-team').textContent = pick.team;
    fragment.querySelector('.preview-meta').textContent = pick.buyBack ? 'Buy back entry' : 'Standard entry';
    fragment.querySelector('.remove-pick').addEventListener('click', () => {
      state.previewPicks = state.previewPicks.filter((candidate) => candidate.id !== pick.id);
      renderPreview();
    });
    elements.previewList.appendChild(fragment);
  }
}

function getPickStatus(teamName) {
  const info = state.tournament?.teamStatus?.[teamName];

  if (!info) {
    return { tone: 'pending', label: 'Awaiting live result', detail: 'No live result available yet.' };
  }

  if (info.latestResult === 'lost') {
    return { tone: 'lost', label: 'Lost', detail: `${teamName} has been eliminated.` };
  }

  if (info.latestResult === 'won') {
    return { tone: 'won', label: 'Won', detail: `${teamName} won its most recent completed game and is still alive.` };
  }

  return { tone: 'pending', label: 'Pending', detail: `${teamName} has not completed its current live pick yet.` };
}

function renderMasterList() {
  elements.masterListGroups.innerHTML = '';
  elements.masterListEmpty.classList.toggle('hidden', state.entries.length > 0);

  const grouped = state.entries.reduce((accumulator, entry) => {
    accumulator[entry.entrantName] ||= [];
    accumulator[entry.entrantName].push(entry);
    return accumulator;
  }, {});

  const entrantNames = Object.keys(grouped).sort((left, right) => left.localeCompare(right));

  for (const entrantName of entrantNames) {
    const card = document.createElement('article');
    card.className = 'entrant-card';

    const entryCount = grouped[entrantName].length;
    const allPicks = grouped[entrantName].flatMap((entry) => entry.picks.map((pick) => ({
      ...pick,
      buyBack: entry.buyBack,
      submittedAt: entry.submittedAt,
    })));

    const header = document.createElement('header');
    header.innerHTML = `
      <div>
        <h3>${entrantName}</h3>
        <p class="meta-row">${entryCount} submitted entr${entryCount === 1 ? 'y' : 'ies'}</p>
      </div>
    `;
    card.appendChild(header);

    const list = document.createElement('ul');
    list.className = 'pick-list';

    for (const pick of allPicks) {
      const status = getPickStatus(pick.team);
      const item = document.createElement('li');
      item.className = `pick-chip ${status.tone}`;
      item.innerHTML = `
        <div>
          <strong>${pick.team}</strong>
          <div class="pick-subtext">Submitted ${new Date(pick.submittedAt).toLocaleString()}</div>
          <div class="pick-subtext">${status.detail}</div>
        </div>
        <div>
          <span class="pick-badge ${status.tone}">${status.label}</span>
          ${pick.buyBack ? '<span class="buy-back-badge">Buy back</span>' : ''}
        </div>
      `;
      list.appendChild(item);
    }

    card.appendChild(list);
    elements.masterListGroups.appendChild(card);
  }
}

function resetEntryForm() {
  elements.teamSelect.value = '';
  elements.entrantName.value = '';
  elements.buyBack.checked = false;
  state.previewPicks = [];
  renderPreview();
}

function handleAddPick() {
  const team = elements.teamSelect.value;
  if (!team) {
    window.alert('Choose a team that is still alive in the tournament first.');
    return;
  }

  if (state.previewPicks.some((pick) => pick.team === team)) {
    window.alert('That team is already in the preview list.');
    return;
  }

  state.previewPicks.push({
    id: crypto.randomUUID(),
    team,
    buyBack: elements.buyBack.checked,
  });
  renderPreview();
}

function handleSubmit() {
  const entrantName = elements.entrantName.value.trim();
  if (!entrantName) {
    window.alert('Enter an entrant name before submitting picks.');
    return;
  }

  if (!state.previewPicks.length) {
    window.alert('Add at least one pick to the preview list first.');
    return;
  }

  const duplicates = getDuplicateTeamsForEntrant(entrantName, state.previewPicks.map((pick) => pick.team));
  if (duplicates.length) {
    const confirmed = window.confirm(`This entrant has already used: ${duplicates.join(', ')}. Submit anyway?`);
    if (!confirmed) {
      return;
    }
  }

  state.entries.push({
    id: crypto.randomUUID(),
    entrantName,
    buyBack: state.previewPicks.some((pick) => pick.buyBack),
    submittedAt: new Date().toISOString(),
    picks: state.previewPicks.map((pick) => ({
      id: pick.id,
      team: pick.team,
      buyBack: pick.buyBack,
    })),
  });

  saveEntries();
  renderMasterList();
  resetEntryForm();
  window.location.hash = 'master-list';
}

elements.addPick.addEventListener('click', handleAddPick);
elements.submitEntry.addEventListener('click', handleSubmit);
elements.jumpMasterList.addEventListener('click', () => {
  document.getElementById('master-list').scrollIntoView({ behavior: 'smooth' });
});
elements.refreshData.addEventListener('click', fetchTournament);
elements.entrantName.addEventListener('input', renderDuplicateWarning);

renderPreview();
renderMasterList();
fetchTournament();
