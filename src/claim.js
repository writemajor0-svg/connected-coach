// Create a second coach from the unplayed league, using only its exported data.
import {unpack, pack} from './codec.js';
import {rebuildFixtures} from './merge.js';

function requireClaim(ok, message) {
  if (!ok) throw new Error(message);
}

const claimPositions = {QB:1,RB:2,TE:3,WR:4,OL:5,DL:6,OLB:7,MLB:7,DB:8,S:9,K:10,P:10};

function requireStarter(doc) {
  const f = doc?.fields;
  requireClaim(f && f.co_mode === '1' && f.rb_coach_side === 'college' &&
    +f.year === 1 && +f.week === 0 && f.stage === '1' &&
    +doc.meta?.year === 1 && +doc.meta?.week === 0 && +doc.meta?.teamId === +f.myteam_id &&
    +f.matchcount === 0 && +f.gamestarts === 0 && +f.roster === 24 && +f.stafflist === 2 &&
    Number.isInteger(+f.teamlist) && +f.teamlist > 32 && +f.teamlist <= 2000,
    'Open a fresh Year 1, Week 0 College Head Coach save with its starting 24-player roster.');
  requireClaim(!JSON.parse(f.rb_coach_mode || '{}').role,
    'Select a head coach slot to start the league.');
  return f;
}

function availableSchool(team, id, owner) {
  return id !== +owner && id === +team.uid && +team.active === 1 && team.name &&
    +team.rb_dynasty_roster_year === 1 && +team.rb_dynasty_initial_size === 24 &&
    typeof team.rb_dynasty_roster === 'string';
}

export function listSchools(doc) {
  const f = requireStarter(doc), schools = [];
  for (let id=0; id < +f.teamlist; ++id) {
    const t = unpack(f['teamlist_' + id]);
    if (availableSchool(t, id, f.myteam_id)) schools.push({id, name:t.name, abbr:t.tla || ''});
  }
  return schools.sort((a,b) => a.name.localeCompare(b.name,'en'));
}

function starterName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  requireClaim(/^[\p{L}\p{M} .’'\-]{1,24}$/u.test(name) && /\p{L}/u.test(name),
    'Enter first and last names of up to 24 letters each. Spaces, periods, apostrophes and hyphens are allowed.');
  return name;
}

function nativePlayer(template, player, school, previous) {
  const position = claimPositions[player.pos];
  requireClaim(position && template.rb_depth_pos === player.pos &&
      typeof player.name === 'string' && typeof player.id === 'string' &&
      player.id.startsWith(school.uid + '-') && player.name.trim().includes(' ') &&
      Number.isFinite(player.stars) && Number.isFinite(player.nil) &&
      player.age >= 18 && player.age <= 24,
    'The exported roster or depth chart is incomplete. Choose another school or use a fresh export.');
  const name = player.name.trim(), split = name.lastIndexOf(' ');
  const real = +player.rb_community_roster === 1;
  const tier = player.rb_talent_tier ?? player.stars;
  const band = Math.max(1, Math.min(5, Math.round(tier)));
  const result = {...template,
    fname: player.rb_community_first || name.slice(0,split),
    lname: player.rb_community_last || name.slice(split+1),
    position, age: player.age, teamid: real ? +school.uid : String(school.uid),
    skin: player.skin, face_x: player.face_x, face_y: player.face_y,
    injury_week: player.injuredWeeks || 0, signed_year: player.joined || 1,
    hof: false, kr: false, resting: 0, suspended: 0, meetingdone: 0,
    xp: 0, xp_level: 1, skill_points: 0, xp_gain: 0, condition: 100,
    rb_depth_pos: player.pos, rb_dynasty_id: player.id, rb_reserve: 0,
    rb_nil_stars: band, rb_roster_star_tier: tier,
    rb_recruit_potential_tier: band, rb_stat_band_v2: band,
    rb_nil_cost: player.nil, rc_cost: player.nil,
    rb_facescan_id: player.rb_facescan_id || '', rb_year1_real_roster: real ? 1 : 0,
    rb_native_rating_source: real ? 'community_csv' : 'procedural_prestige',
    curriculum_vitae: String(template.curriculum_vitae || '').split(previous.name).join(school.name)
  };
  for (const attr of ['Speed','Stamina','Strength','Skill']) {
    const current = player['rb'+attr], max = player['rbMax'+attr];
    requireClaim(Number.isFinite(current) && Number.isFinite(max) && current >= 0 && max >= current && max <= 10,
      'This player is missing a valid rating. Choose a fresh roster.');
    result[attr.toLowerCase()] = current;
    result['max_'+attr.toLowerCase()] = max;
  }
  for (const key of Object.keys(result)) {
    if (key.startsWith('stat_')) result[key] = 0;
    if (key.startsWith('season_')) result[key] = player.stats?.[key.slice(7)] ?? 0;
    if (key.startsWith('career_')) result[key] = player.careerStats?.[key.slice(7)] ?? 0;
  }
  return result;
}

export function claim(doc, schoolId, firstName, lastName) {
  const source = requireStarter(doc), id = Number(schoolId);
  requireClaim(Number.isInteger(id) && id >= 0 && id < +source.teamlist, 'Choose a school from this league.');
  const target = unpack(source['teamlist_' + id]);
  requireClaim(availableSchool(target, id, source.myteam_id), 'Choose a different active college program.');
  const first = starterName(firstName), last = starterName(lastName);
  const host = unpack(source['teamlist_' + source.myteam_id]);
  const players = JSON.parse(target.rb_dynasty_roster);
  requireClaim(Array.isArray(players) && players.length === 24 && new Set(players.map(p => p.id)).size === 24,
    'This school lacks a full 24-player starter roster.');
  const f = Object.assign(Object.create(null), source);
  // An independent slot and trophy collection keep the original coach intact.
  const slot = +doc.meta.slot === 1 ? 2 : 1;
  const guest = {...doc, fields:f, meta:{...doc.meta,teamId:id,team:target.name,slot}};
  const uid = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => (x%36).toString(36)).join('');
  const trophies = JSON.parse(decodeURIComponent(f.rb_trophies));
  Object.assign(trophies,{id:uid,slot,name:Array.from(first)[0]+'. '+last,at:{y:1,w:0},
    seasons:[],awards:[],records:[],career:null});
  Object.assign(f,{
    myteam_id: String(id), fname_coach:first, lname_coach:last, fname:first, lname:last,
    rb_trophy_id: uid, rb_trophies: encodeURIComponent(JSON.stringify(trophies)),
    rb_people:'', rb_portal_moods:'', rb_coach_decisions:'', rbc27_recruit_pool:'',
    rbc27_coordinator_scout_reports:'', rb_past_champs:'', rb_nfl_state:'',
    prematch_dilemma_done:'0', purchased_credit:'0', season_credits_purchased:'0',
    recruitment_credits: f.recruitment_credits_cap, rc_season_earned:f.recruitment_credits_cap,
    rc_lifetime_earned:'0', rc_lifetime_spent:'0'
  });
  // Non-roster details (staff, facilities, recruitment cap, cosmetic and
  // academic templates) are shared starting conditions, then evolve separately.
  const zero = unpack(f.teamlist_0);
  const staff = {};
  for (let j=0; j<+f.stafflist; ++j) {
    const person = unpack(f['stafflist_'+j]);
    staff[+person.position === 101 ? 'DC' : 'OC'] = [person.fname + ' ' + person.lname,person.age];
  }
  zero.rb_coach_people = JSON.stringify({v:1,next:1,c:{},start:1,st:{[id]:staff}});
  delete zero.rb_job_security;
  delete zero.rb_news;
  f.teamlist_0 = pack(zero);
  target.rb_year1_native_seeded = 1;
  f['teamlist_'+id] = pack(target);
  // Depth-chart edits can change the host's roster ordering before the
  // invite. Never use a QB's position-specific template for a defender.
  const byPosition = new Map();
  for (let i=0; i<+source.roster; i++) {
    const template=unpack(source['roster_'+i]), position=template.rb_depth_pos;
    if (!byPosition.has(position)) byPosition.set(position,[]);
    byPosition.get(position).push(template);
  }
  players.forEach((player,i) => {
    const template=byPosition.get(player.pos)?.shift();
    requireClaim(template, 'The starting depth chart has changed. Use a new College Head Coach team.');
    f['roster_'+i] = pack(nativePlayer(template, player, target, host));
  });
  return rebuildFixtures(guest);
}
