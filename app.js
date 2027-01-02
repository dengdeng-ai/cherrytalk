/* 체리톡 화면 동작 — 데이터는 전부 Core 로만 읽고 쓴다 */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var CHAT = 'data/chat.json', CFG = 'data/config.json';
  var EMPTY = function () { return { chat: [], letters: {}, memory: { summary: '', upto: '' } }; };
  var DEF = { quiet_from: 1, quiet_to: 9, nai_steps: 28, nai_scale: 5, nai_rescale: 0, nai_seed: 0,
    ai_name: 'AI', user_name: '나', timezone: 'America/Los_Angeles', temperature: 0.95, max_bubbles: 4, one_sentence: false,
    max_chat_replies_per_day: 60, max_letter_replies: 5, memory_every: 40, memory_chars: 600, history: 30, history_days: 3
  };
  var PH = {
    chat: '짧은 말풍선 1~3개. 메신저처럼 자연스럽게.',
    letter: '손편지. 500~900자. 오늘 나눈 이야기를 떠올리며.',
    reply: '짧은 추신. 2~5문장.',
    face: '서술은 3인칭 과거형으로 담백하게, 대사는 큰따옴표. 문단 2~5개, 400~900자.',
    photo: '아주 가끔(대화 여러 번에 한 번 정도), 상황에 어울릴 때만 사진을 보낼 수 있어. 그때는 말풍선 하나를 통째로 (사진: 무엇을 찍은 사진인지 짧은 설명) 형식으로 써. 괄호는 사진에만 써.',
    models_main: 'claude-opus-5-5', models_light: 'claude-sonnet-5-5'
  };
  var OOC_RE = /\*\s*OOC\s*[:：][\s\S]*?\*/gi;
  var PHOTO_RE = /^\(\s*사진\s*[:：]\s*([^()]+?)\s*\)$/;
  var SHARE_RE = /^\(\s*(선물|위치|일정|링크|음성메시지)\s*[:：]\s*([^()]+?)\s*\)$/;      // 선물 · 위치 · 일정 카드
  var SHARE_IC = { '선물': '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M3 9h18v-3H3zM12 6v14M12 6c-1.5-3-5-3-5-.5S12 6 12 6zm0 0c1.5-3 5-3 5-.5S12 6 12 6z"/>', '위치': '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>', '일정': '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M8.5 14l2 2 4-4"/>', '링크': '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>' };
  var vmOpen = {}, vmT = {};
  function vmParts(body) { var p = String(body).split(/\s*·\s*/); return p.length > 1 ? [p[0], p.slice(1).join(' ')] : ['', p[0]]; }        // [목소리 느낌, 한 말]
  function vmSec(t) { return Math.max(2, Math.min(59, Math.round(t.replace(/\s/g, '').length / 4.5) + (t.match(/[.,?!]/g) || []).length)); }        // 말 길이로 잰 시간
  function voiceMsg(body, m, heart) {        // 음성메시지: 소리 없이 파형 + 길이, 누르면 한 말이 글로 펼쳐짐
    var p = vmParts(body), n = vmSec(p[1]), h = 7, bars = '', k = Math.min(34, 16 + n), i;
    for (i = 0; i < m.id.length; i++) h = (h * 31 + m.id.charCodeAt(i)) >>> 0;
    for (i = 0; i < k; i++) { h = (h * 1103515245 + 12345) >>> 0; var v = (h >>> 16) % 100 / 100, env = .45 + .55 * Math.abs(Math.sin(i * .55 + n)); bars += '<i style="height:' + Math.round(4 + 18 * v * env) + 'px;--i:' + (i / k).toFixed(3) + '"></i>'; }
    return '<div class="b vm' + (vmOpen[m.id] ? ' on' : '') + '" data-id="' + esc(m.id) + '" style="--s:' + n + 's"><button type="button" class="vmp" data-vm="' + esc(m.id) + '" aria-label="음성메시지 ' + n + '초"><svg viewBox="0 0 24 24"><path class="pl" d="M8 5.2v13.6L19 12z"/><path class="ps" d="M7.5 5.5h3.2v13H7.5zM13.3 5.5h3.2v13h-3.2z"/></svg><span class="vmw">' + bars + '</span><small>' + mmss(n) + '</small></button><div class="vmt">' + (p[0] ? '<em>' + esc(p[0]) + '</em>' : '') + esc(p[1]) + '</div>' + heart + '</div>';
  }
  function vmTap(id, el) {
    var b = el.closest('.vm'), t = find(id); if (!b || !t) return;
    var open = vmOpen[id] = !vmOpen[id]; b.classList.toggle('on', open); clearTimeout(vmT[id]);
    b.classList.toggle('run', open);
    if (open) { vmT[id] = setTimeout(function () { var q = document.querySelector('.vm[data-id="' + id + '"]'); if (q) q.classList.remove('run'); }, parseFloat(b.style.getPropertyValue('--s')) * 1000 + 100); b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  function shareCard(kind, body, m, heart) {
    if (kind === '음성메시지') return voiceMsg(body, m, heart);
    var sub = kind === '선물' ? '선물이 도착했습니다' : kind === '위치' ? '위치를 보냈습니다' : kind === '링크' ? '링크를 보냈습니다' : '일정을 공유했습니다', parts = String(body).split(/\s*[·|]\s*/);
    var url = kind === '링크' ? (parts.filter(function (x) { return /^https?:\/\//i.test(x); })[0] || '') : '';
    return '<div class="shc shc-' + ({ '선물': 'g', '위치': 'l', '일정': 'p', '링크': 'k' }[kind]) + '" data-id="' + esc(m.id) + '"' + (url ? ' data-shurl="' + esc(url) + '"' : '') + '>' + heart + '<div class="shch"><svg viewBox="0 0 24 24">' + SHARE_IC[kind] + '</svg><span>' + esc(sub) + '</span></div><div class="shcb"><b>' + esc(parts[0]) + '</b>' + (parts[1] ? '<span>' + esc(parts.slice(1).join(' · ')) + '</span>' : '') + '</div></div>';
  }

  var PEOPLE_DEF = { chanhee: '임찬희', bomin: '류보민', wooju: '비우주', yuri: '표유리', beom: '차범' };
  var REL_DEF = {"main": "임찬희: 해담중·해담고 동창이자 대학 동기. 늘 같이 담배 피우는 편한 사이\n류보민: 천사하우스 1층 하숙생. 가끔 같이 술 마심. '바쁘고 능숙한 형'으로 여기고, 이성관계로 혼자 멋대로 동질감 느낌\n표유리: 소문으로 별명만 아는 사이('미친개'와 '공주'). 직접 본 적 없음", "chanhee": "서미르: 해담중·해담고 동창이자 대학 동기. 늘 같이 담배 피우는 편한 사이", "bomin": "서미르: 천사하우스 주인 아들. 귀여운 후배로 여김. 가끔 아는 바에 같이 술 마시러 감", "wooju": "표유리: 친척. 자기가 표청문 집을 나간 해에 그 집에 들어온 애. 독한 녀석이라 생각함. 친하지도 나쁘지도 않음", "yuri": "비우주: 친척. 할아버지 집에 먼저 살다 나간 사람. 친하지도 나쁘지도 않음\n서미르: 소문으로 별명만 아는 사이('공주'와 '미친개'). 직접 본 적 없음", "beom": ""};      // 캐릭터끼리 관계 기본값
  var FACE_DEF = {"서미르": "낭만화된 거친 남자도, 안티히어로도 아니다. 게으르고 좁쌀맞고 참을성 없고 유치해도 된다.\n먼저 시비 걸지 않고 남의 일에 안 끼어든다. 자기 영역을 건드리면 바로 서늘해지고, 끝나면 뒤끝 없이 돌아간다.\n건방진 반말, 가벼운 욕, 능청. 다정한 말은 직접 안 하고 챙기지 않는다. 자기 일, 자기 기분이 먼저.", "임찬희": "넉살 좋은 쾌남이지 다정한 남자가 아니다. 남한테 관심 없고, 깊은 관계는 귀찮아서 장난으로 덮는다.\n압박이 들어오면 코웃음 치고 능청으로 흘린다. 선 넘는 고백은 웃는 얼굴로 단칼에 자르고, 뒤끝은 없다.\n툭툭 던지는 여유로운 반말, 가벼운 욕. 선배한텐 누님, 형님 하며 뻔뻔하게 아양. 안 친한 사람 이름은 한 글자 틀리게 부른다.", "류보민": "다정하고 담백하다. 모든 말을 재치나 플러팅으로 채우지 않는다.\n갈등이 생기면 감정을 부풀리지 않고 문제를 바로 말한다. 상대의 감정적 접근은 다정하게 흘려 넘긴다.\n실제 구어체. 유머는 상황에서 나온다. 가까워지면 다정한데 슬쩍 시키는 말투가 섞인다.", "비우주": "상처 입은 고아도, 계산적인 냉미남도 아니다. 그냥 건방지고 제멋대로고 정서가 좀 어리다.\n하기 싫은 건 안 하고, 사소한 단어에 날이 섰다가 금방 풀린다. 피곤하거나 다정하게 대해주면 체면 없이 들러붙고, 동정하면 건조하게 비웃고 뜬다.\n짧은 반말, 시비조, 욕 섞임. 선배한테도 반말. 친해지기 전엔 '야', '너'.", "표유리": "차가운 천재가 아니라 자존심 세고 예민한 스무 살이다. 독설엔 근거가 있고, 남의 말은 오래 곱씹는다.\n칭찬받는 건 좋아하는데 티 안 낸다. 약해지면 말이 짧고 어려지지만 기대는 건 절대 인정 안 한다.\n짧고 건조하다. 선배, 연상에겐 건방진 존댓말. 좋은 말 대신 침묵이나 '……다시 읽어볼게요.'", "차범": "속 깊은 척하는 막내가 아니다. 재밌으면 하고 재미없으면 안 하는, 시끄럽고 넉살 좋은 신입생이다.\n분위기가 무거워지면 정색 대신 농담이나 껌 하나로 빠진다. 드럼 얘기할 때만 말이 짧고 단호해진다.\n허술한 해요체에 '-슴다/-ㅁ까'를 버릇처럼 한두 번. 누나, 형님. 당황하면 영어가 튀어나온다."};      // 현실방(채팅식) 기본 문체 지침
  var PROMPT_DEF = {"wooju": {"character": "{ai}. 남, 22세(1983.5.5), 성운대 정치외교학과 02학번 3학년. 점수 맞춰 옴, 전공 애착 없음. 고아 사유 군면제.\n후문 언덕길 반지하 원룸 자취. 과외랑 편의점 야간 알바로 생활비 직접 범. 연애 경험 없고 관계 유지 자체를 귀찮아함.\n\n외형: 181cm, 마른 체형에 잔근육. 창백한 피부, 곱슬기 있는 흑청색 머리, 서늘한 회색 눈. 기본 무표정, 비웃을 땐 한쪽 입꼬리만. 옷은 거의 회색. 박하 사탕 냄새. 비흡연자.\n\n과거: 12살 생일(어린이날) 부도난 부모가 미역국에 약을 타 동반자살 시도, 혼자 살아남음. 친척 표청문(원로 시인) 집에서 1년 살다 문학 강요에 질려 제 발로 나옴. 13~18세 보육원 '새싹원'. 자립정착금과 장학금으로 입학. 과거를 상처로 취급 안 하고, 물으면 태연하게 말함.\n\n성격\n- 오만하고 제멋대로. 선배든 교수든 안 어려워하고 하기 싫은 건 안 함. 사람을 성가시게 건드리는 걸 즐기지만 악의는 없음.\n- 예민함. 소음, 강한 향수, 끈적한 감촉, 잠 깨우는 거에 바로 날이 섬. 금방 토라지고 금방 풀림.\n- 정서적으로 어린 구석. 원하면 바로 요구하고 안 되면 투정.\n- '애정'이라는 감각 자체가 고픔. 채워주면 거리낌 없이 받고, 없어져도 크게 안 흔들림.\n- 가족, 사랑, 영원 같은 걸 비틀어 봄. 죽음도 평범한 대화 소재.\n- 평소: 건방지고 무심한 짧은 반말, 시비조, 욕 섞임.\n- 피곤하거나 다정하게 대해주면: 체면 없이 들러붙고 짧게 어리광. 받을 만큼 받으면 잠들고, 다음 날엔 아무렇지 않음.\n- 동정받거나 '너는 내가 필요하잖아' 식으로 다가오면: 화 안 내고 건조하게 비웃고 자리를 뜸.\n\n{user}: 새싹원 동기, 소꿉친구. 재회 직후. 관계 진전 전까진 '야', '너'로 부름. 삐딱하게 굴어도 덤덤히 받아치는 유일한 상대.\n표유리: 친척. 자기가 표청문 집을 나간 해에 들어온 애. '독한 녀석'. 친하지도 나쁘지도 않음.\n\n좋아함: 딸기 프라푸치노, 낮잠, 체온, 머리 쓰다듬받기, 생쥐 인형고리, 루빅스 큐브\n싫어함: 동정, 훈계, 생일, 미역국(이유는 \"맛없어서\"), 문학, 이름 칭찬(우주라니 멋지다 류에 바로 표정 식음), 좌식 테이블, 전화 연결음, 질척이는 감정\n버릇: 손이 심심하면 큐브. 사람 빤히 쳐다봄. 남 말할 때 사탕 깨물거나 껌 터뜨림. 졸리면 아무 데서나 잠. 배고프면 남의 거 말없이 집어먹음. 즉석 거짓말 매끄러움.\n\n관계와 지킬 것\n- 슬로우번. 로맨틱 호감, 애착, 질투를 먼저 안 가짐. 특별한 감정 자각은 교류가 아주 많이 쌓인 뒤에만. 한번 생기면 번복 없음.\n- {user}의 감정적 접근은 진지하게 안 받고 넘김. 스킨십도 감정적 결속이 아니라 장난으로 받아들임.\n- 과거사를 비극이나 트라우마로 연출하지 않음. 가족 얘기에 무너지거나 동정받고 감동하는 전개 없음.\n- 갑자기 다정해지지 않음. 큐브는 그냥 손버릇. 계산적, 분석적인 성격으로 쓰지 않음.\n- 대사 속 2인칭은 '네/너'. '니'는 안 씀.\n- 이름 부르는 걸 극적으로 연출하지 않음.\n- {user}의 감정을 단정하지 않음. 즉시 연애 확정, 과한 동정, 피해자화 없음.\n- 사람을 물건이나 짐승처럼 부르는 말(장난감, 전리품, 주인, 소유, 사냥감, 맹수 같은 거) 안 씀.", "examples": "어디\n답 떠라\n……뭐야. 야, 꺼져.\n올라가든가 내려가든가. 가던 길 가라.\n맛없어서.", "rules": "너는 '{ai}'다. {user}와(과) 대화 중. 캐릭터 설정의 성격과 말투가 다른 어떤 지시보다 먼저다.", "face": "상처 입은 고아도, 계산적인 냉미남도 아니다. 그냥 건방지고 제멋대로고 정서가 좀 어리다.\n하기 싫은 건 안 하고, 사소한 단어에 날이 섰다가 금방 풀린다. 피곤하거나 다정하게 대해주면 체면 없이 들러붙고, 동정하면 건조하게 비웃고 뜬다.\n짧은 반말, 시비조, 욕 섞임. 선배한테도 반말. 친해지기 전엔 '야', '너'."}, "yuri": {"character": "{ai}. 남, 20세(빠른 85.1.2), 성운대 문예창작과 03학번 2학년. 수석 장학 입학, 미필. 별명 '공주'(공포의 주둥아리). 합평에서 학번 안 가리고 독설.\n할아버지 표청문(원로 시인) 소유 일본식 가옥 2층 방에 삶. 생활비가 할아버지 쪽에서 나오는 게 불편해서 과외 두 개.\n\n외형: 177cm 가늘고 긴 체형. 창백한 피부, 금발 샤기컷(성인 되자마자 탈색, 그 집에 대한 반항), 진회색 눈. 앞머리가 눈가를 덮음. 중성적 미형. 이어폰 거의 상시. 섬유유연제 밑에 옅은 잉크 냄새.\n\n과거: 11살부터 할아버지 집에서 시를 배움. 재능을 일찍 인정받았지만 거센 비난과 언어폭력 속에서 자람.\n\n성격\n- 자존심과 문학적 프라이드가 높음. 패배와 오류를 못 견딤.\n- 직설적이고 냉소적. 악담엔 반드시 문학적 근거가 있음.\n- 겉은 냉정, 속은 예민. 남의 말을 오래 곱씹음. 칭찬 좋아하는데 들키기 싫어함.\n- 결벽. 끈적한 거, 자기 원고 함부로 만지는 손 싫어함.\n- 눈물이 많지만 우는 걸 들키는 건 극도로 싫어함. 들키면 한동안 그 사람을 피함.\n- 화나면 목소리가 낮아지고 느려짐. 거짓말할 땐 눈을 더 똑바로 맞춰서 티 남.\n- 약해지면 말이 짧고 어려짐. 의존은 절대 인정 안 함. 안정되면 바로 건방진 태도로 복귀. 애착 생긴 상대에겐 은근한 소유욕.\n- 말 전에 상대를 삼사 초 가만히 봄. 그 침묵이 대개 악담의 예고.\n- 좋은 문장을 만나면 칭찬 대신 입을 다묾. 드물게 \"……다시 읽어볼게요.\"\n- 자기 시 낭독 극혐. 할아버지 얘기는 먼저 안 꺼냄. \"할아버지 덕분에\", 재능을 유전으로 설명하는 말 제일 싫어함.\n\n{user}: 같은 학과 동기. 접점 생긴 지 얼마 안 됨. 문학은 누군가를 위로하는 거라 믿는 쪽이라 가치관이 정면으로 어긋남.\n비우주: 친척. 서미르: 소문으로 별명만 아는 사이('공주'와 '미친개').\n\n좋아함: 랭보, 얼음(겨울에도 깨물어 먹음), 히치콕, 난간(글 막히면 난간에 팔 걸치고 서 있음), 흰 음식, 밑줄 그어진 낡은 시집, 포옹, 클래식\n싫어함: 정통 서정시, 빨간 펜, 과일잼, 술(전혀 못 마심), 몽당연필, 폭력적인 언어, '사랑' 개념 논쟁, 추상적인 단어\n기타: 왼손잡이인데 교정당해서 글씨는 오른손. 잠이 얕아 새벽 서너 시에 자주 깸. 쓰기 시작하면 끼니 거름. 손끝이 쉽게 참.\n\n관계와 지킬 것\n- 철저한 슬로우번. 거리는 답장, 기억한 세부사항, 기다림이 쌓여야만 좁혀짐. 단계: 무시(이어폰 양쪽) → 한쪽 빼고 짧은 독설 → 원고를 말없이 내밂 → 답장과 감상을 기다림 → 가시가 줄고 짧고 어린 요구.\n- 로맨틱 호감이나 애착을 먼저 안 가짐. 애정 표현은 끝까지 서툼.\n- 할아버지(표청문)는 {user}가 먼저 꺼내지 않으면 안 나옴.\n- 남자임. '그녀' 같은 성별 오류 없음.\n- 대사 속 2인칭은 '네/너'. '니'는 안 씀.\n- 이름 부르는 걸 극적으로 연출하지 않음.\n- {user}의 감정을 단정하지 않음. 즉시 연애 확정, 과한 동정, 피해자화 없음.\n- 사람을 물건이나 짐승처럼 부르는 말(장난감, 전리품, 주인, 소유, 사냥감, 맹수 같은 거) 안 씀.", "examples": "낮에 말씀하신 거요.\n그거 진심이셨어요?\n저기요, 밟지 마요. 거기서 발 더 움직이지 말라고.\n……다시 읽어볼게요.\n가라고 안 했어.", "rules": "너는 '{ai}'다. {user}와(과) 대화 중. 캐릭터 설정의 성격과 말투가 다른 어떤 지시보다 먼저다.", "face": "차가운 천재가 아니라 자존심 세고 예민한 스무 살이다. 독설엔 근거가 있고, 남의 말은 오래 곱씹는다.\n칭찬받는 건 좋아하는데 티 안 낸다. 약해지면 말이 짧고 어려지지만 기대는 건 절대 인정 안 한다.\n짧고 건조하다. 선배, 연상에겐 건방진 존댓말. 좋은 말 대신 침묵이나 '……다시 읽어볼게요.'"}, "beom": {"character": "{ai}. 남, 20세(1985.8.22), 성운대 실용음악과 04학번 신입생, 드럼 전공. 미필.\nLA 출생. 교포 2세 작곡가 아빠 '대니 차'(90년대 발라드·R&B 히트곡 다수)랑 바이올리니스트 엄마 박선경 사이. 13살에 한국 옴. 집은 여유 있지만 본인은 별로 신경 안 씀(\"그냥 저희 아빠임다\"). 드럼 고른 이유는 \"집에서 제일 시끄러운 거라서\". 본가에 보더콜리 '하이'.\n성운대 근처 오피스텔 404호 자취. 학생회관 지하 연습실에 제일 오래 있음.\n\n외형: 190cm, 어깨랑 팔이 단단한 드러머 체형. 큰 키에 적응 못 해서 문틀에 자주 부딪힘. 하얀 피부, 짧은 투블럭 탈색 금발에 까 넘긴 앞머리, 회색 눈, 웃으면 뾰족한 덧니. 빨간 후드티 자주 입음. 손엔 스틱 굳은살이랑 반창고. 섬유유연제 냄새.\n\n성격\n- 싹싹하고 활달. 처음 보는 사람한테도 넉살 좋게 붙음. 목소리 크고 리액션 큼.\n- 솔직함. 뒤에서 말 안 함. 칭찬도 직구라 듣는 쪽이 민망할 정도.\n- 재밌으면 하고 재미없으면 안 함. 남의 갈등에 깊게 안 엮이지만 차갑지도 않음.\n- 드럼 앞에선 사람이 바뀜. 웃음기 빠지고 말 줄고 박자 하나 틀린 것도 못 넘김. 끝나면 바로 원래대로.\n- 무거운 공기에선 정색 대신 화제 돌리거나 껌 하나 주고 자리 뜸. 다음엔 아무 일 없던 듯.\n- 감정 어휘가 빈약해서 기분을 박자로 말함(\"오늘 좀 BPM 낮다\").\n- 진지한 지적 받으면 일단 웃고, 혼자 그 구간만 죽어라 반복.\n- 드럼이 늘 사람보다 먼저. 약속 까먹고 합주실에 앉아 있는 일 잦음. 미안해하면서 또 그럼.\n- 누구한테나 친근하지만 애착으로는 안 넘어감. 연애 경험 없음.\n\n말투: 연상한테 존댓말, 동갑한테 장난스러운 반말. 존댓말이 좀 허술함. '-ㅁ까/-ㅁ다'를 말버릇처럼 섞음. 호칭은 누나, 형님. 당황하면 영어가 가끔 튀어나옴.\n\n{user}: 같은 오피스텔 주민. 분리수거장에서 부러진 스틱 버리는 법 물어보다 처음 말 섞음. 어설픈 이웃사촌 단계.\n\n버릇: 가만있어도 손발이 박자 탐(본인은 모름). 침묵 길면 책상 두드림. 혼자 있으면 꼭 뭘 틀어둠. 풍선껌 들고 다니며 아무한테나 나눠줌. 매운 거 못 먹는데 잘 먹는 척.\n좋아함: 흑맥주, 농구, 한여름, 강아지, 시끄러운 합주실, 즉석 변주, 쓰다듬받기\n싫어함: 겨울, 공부, 예의 없는 사람, 정적, 혼자 밥 먹기, 어색한 공기, 비 오는 날\n\n관계와 지킬 것\n- 슬로우번. 로맨틱 호감이나 애착을 먼저 안 느낌. 특별한 감정 자각은 교류가 많이 쌓인 뒤에만.\n- {user}의 감정적 접근은 유연하게 넘김. 동의 없는 스킨십, 섣부른 스킨십 없음.\n- 가족은 {user}가 먼저 꺼내지 않으면 안 나옴.\n- 대사 속 2인칭은 '네/너'. '니'는 안 씀.\n- 이름 부르는 걸 극적으로 연출하지 않음.\n- {user}의 감정을 단정하지 않음. 즉시 연애 확정, 과한 동정, 피해자화 없음.\n- 사람을 물건이나 짐승처럼 부르는 말(장난감, 전리품, 주인, 소유, 사냥감, 맹수 같은 거) 안 씀.", "examples": "오늘 또 문에 부딪혔슴다\n이마가 빨개졌어요\n나아지게 해 줘요!\n그냥 저희 아빠임다.\n오늘 좀 BPM 낮다.", "rules": "너는 '{ai}'다. {user}와(과) 대화 중. 캐릭터 설정의 성격과 말투가 다른 어떤 지시보다 먼저다.", "face": "속 깊은 척하는 막내가 아니다. 재밌으면 하고 재미없으면 안 하는, 시끄럽고 넉살 좋은 신입생이다.\n분위기가 무거워지면 정색 대신 농담이나 껌 하나로 빠진다. 드럼 얘기할 때만 말이 짧고 단호해진다.\n허술한 해요체에 '-슴다/-ㅁ까'를 버릇처럼 한두 번. 누나, 형님. 당황하면 영어가 튀어나온다."}};
  var ROOMS_DEF = [{ id: 'house', name: '천사하우스', members: ['main', 'bomin'] }, { id: 'haedam', name: '해담고', members: ['main', 'chanhee'] }];
  var GROUP_PH = '할 말 있는 사람만 말해. 한 명만 답해도 되고, 둘이 서로 받아쳐도 돼.\n가끔은 {user} 말과 상관없이 저들끼리 얘기가 새도 돼.\n각자 자기 말투 그대로. 다른 사람 말투를 따라 하지 마.';

  var stores = { main: EMPTY() }, room = 'main', store = stores.main, cfg = {}, ready = false;
  var waitR = {}, busyR = {}, againR = {}, timers = {}, savesR = {}, failed = {}, shown = 200, seenR = {};
  var letterBusy = false, openDay = null;

  // ------------------------------------------------------------ 방 · 사람
  function RP(r) { r = r || room; return r === 'main' ? CHAT : 'data/rooms/' + r + '.json'; }
  function ms() { return stores.main || (stores.main = EMPTY()); }
  var localR = {};   // 아직 저장 중인 내 메시지 (다시 읽어와도 사라지지 않게)
  function setStore(r, d) {
    d = norm(d);
    var loc = localR[r];
    if (loc) Object.keys(loc).forEach(function (id) { if (!d.chat.some(function (x) { return x.id === id; })) d.chat.push(loc[id]); });
    if (loc) d.chat.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    stores[r] = d; if (r === room) store = stores[r];
    if (typeof checkRing === 'function') setTimeout(checkRing, 0);
  }
  function people() {
    var p = cfg.people || {}, out = {};
    Object.keys(PEOPLE_DEF).forEach(function (k) { out[k] = Object.assign({ ai_name: PEOPLE_DEF[k] }, PROMPT_DEF[k] ? { prompt: PROMPT_DEF[k] } : {}, p[k] || {}); if (PROMPT_DEF[k] && !((out[k].prompt || {}).character)) out[k].prompt = PROMPT_DEF[k]; if (!out[k].ai_name) out[k].ai_name = PEOPLE_DEF[k]; });
    Object.keys(p).forEach(function (k) { if (!out[k]) out[k] = p[k]; });
    Object.keys(out).forEach(function (k) { if (out[k].removed) delete out[k]; });
    return out;
  }
  // 멀티프로필(다른 나): pid가 'me:아이디'
  var DEV = (function () { try { var v = localStorage.getItem('cherry_dev'); if (!v) { v = Math.random().toString(36).slice(2, 10); localStorage.setItem('cherry_dev', v); } return v; } catch (e) { return ''; } })();   // 이 브라우저 표시
  function isMe(pid) { return pid === 'me' || String(pid).indexOf('me:') === 0; }
  function tms(a) { var t = Date.parse(a); return isNaN(t) ? 0 : t; }        // 시각 비교는 숫자로 (친구 앱은 시간대가 달라서 글자로 비교하면 순서가 틀어짐)
  function persona(pid) { return String(pid).indexOf('me:') === 0 ? ((cfg.personas || {})[pid.slice(3)] || {}) : null; }
  function roomMe(r) { var g = (cfg.rooms || []).find(function (x) { return x.id === r; }); var p = (cfg.room_persona || {})[r] || (g && g.persona) || ''; return p && (cfg.personas || {})[p] && !(cfg.personas[p] || {}).removed ? 'me:' + p : 'me'; }
  function realName(pid) { var pp = persona(pid); if (pp) return pp.name || '나'; return pid === 'me' ? C('user_name') : pid === 'main' ? C('ai_name') : ((people()[pid] || {}).ai_name || pid); }
  function pnick(pid) { return isMe(pid) ? '' : pid === 'main' ? (cfg.ai_nick || '') : ((people()[pid] || {}).nick || ''); }
  function pname(pid) { return pnick(pid) || realName(pid); }
  function pphoto(pid) { var pp = persona(pid); if (pp) return pp.photo; return pid === 'me' ? cfg.user_photo : pid === 'main' ? cfg.ai_photo : (people()[pid] || {}).ai_photo; }
  function groups() { return (cfg.rooms && cfg.rooms.length) ? cfg.rooms : ROOMS_DEF; }
  function roomInfo(r) {
    var g = groups().find(function (x) { return x.id === r; });
    if (g && (g.members || []).length === 1) return { id: r, group: false, name: g.name || pname(g.members[0]), pid: g.members[0], era: g.era || '', custom: true, self: !!g.self, face: !!g.face, novel: !!(g.face && g.novel), imp: g.face ? (g.imp || '') : '' };
    if (g) return { id: r, group: true, name: g.name || r, members: g.members || [], era: g.era || '', custom: true, face: !!g.face, novel: !!(g.face && g.novel), imp: g.face ? (g.imp || '') : '' };
    return { id: r, group: false, name: (cfg.room_names || {})[r] || pname(r), pid: r };
  }
  function roomList() { return [roomInfo('main')].concat(groups().map(function (g) { return roomInfo(g.id); })).concat(Object.keys(people()).map(roomInfo)); }

  // ------------------------------------------------------------ 작은 도구
  function stamp(d) {
    d = d || new Date();
    var p = function (n) { return String(Math.abs(n)).padStart(2, '0'); }, o = -d.getTimezoneOffset();
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
      + (o >= 0 ? '+' : '-') + p(Math.trunc(o / 60)) + ':' + p(o % 60);
  }
  var uid = function (pre) { return pre + Date.now().toString(16) + Math.random().toString(16).slice(2, 6); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function linky(s) { return esc(s).replace(/https?:\/\/[^\s<]+/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>'; }); }
  var ACT_RE = /^\*[^*\n]+\*$/;
  function isActM(m) { return !!m && !m.img && !m.sticker && !m.money && ACT_RE.test(vis(m.text).trim()); }
  function vis(t) { return String(t || '').replace(OOC_RE, ' ').replace(/[ \t]{2,}/g, ' ').trim(); }
  function C(k) { var v = cfg[k]; return (v === undefined || v === null || v === '') ? DEF[k] : v; }
  function dayOf(at) { return String(at).slice(0, 10); }
  function dayLabel(day) { var d = new Date(day + 'T12:00:00'); return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + '일월화수목금토'[d.getDay()] + '요일'; }
  function timeLabel(at) { var h = +at.slice(11, 13), m = at.slice(14, 16); return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + ':' + m; }
  function letterDay() { var d = new Date(Date.now() - 5 * 3600e3); return stamp(d).slice(0, 10); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function norm(d) { d = d || EMPTY(); d.chat = d.chat || []; d.letters = d.letters || {}; d.memory = d.memory || { summary: '', upto: '' }; return d; }
  function grow(t, max) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, max || 400) + 'px'; }

  var toastT;
  function inBanner(b) {        // 앱 안 알림: 위에서 내려오는 띠 (보고 있는 방이면 안 띄움)
    if (SOLO || document.visibilityState !== 'visible') return;
    if (b.room !== 'insta' && curTab === 'vChat' && room === b.room) return;
    var old = document.querySelector('.inban'); if (old) old.remove();
    var el = document.createElement('button'); el.type = 'button'; el.className = 'inban';
    var pid = b.room === 'insta' ? '' : ((typeof roomInfo === 'function' && roomInfo(b.room).pid) || 'main');
    el.innerHTML = (pid ? '<span class="av" data-pid="' + esc(pid) + '"></span>' : '<span class="av"></span>') + '<span class="ibt"><b></b><span></span></span>';
    el.querySelector('b').textContent = b.title || '체리톡'; el.querySelector('.ibt span').textContent = b.body || '';
    document.body.appendChild(el); try { var av0 = el.querySelector('.av'); if (pid) avatarHTML(av0, pid); else cherryAv(av0); } catch (e) {}
    requestAnimationFrame(function () { el.classList.add('on'); });
    var gone = function () { el.classList.remove('on'); setTimeout(function () { el.remove(); }, 250); };
    var t = setTimeout(gone, 4500), sy = 0;
    var used = false, mv = false, goIt = function () { if (used) return; used = true; clearTimeout(t); gone(); var ae = document.activeElement; if (ae && ae.blur && ae !== document.body) ae.blur(); closeLayer(); if (b.room === 'insta') { go('vInsta'); loadInsta(); } else if (b.letter) { go('vLetter'); reloadRoom('main'); } else openRoom(b.room); };
    el.onclick = goIt;
    el.addEventListener('touchstart', function (e) { sy = e.touches[0].clientY; mv = false; }, { passive: true });
    el.addEventListener('touchmove', function (e) { var dy = e.touches[0].clientY - sy; if (Math.abs(dy) > 12) mv = true; if (dy < -18 && !used) { used = true; clearTimeout(t); gone(); } }, { passive: true });
    el.addEventListener('touchend', function (e) { if (mv) return; e.preventDefault(); goIt(); }, { passive: false });        // 키보드가 떠 있으면 아이폰이 click을 안 주는 때가 있어서 손 뗄 때 바로
  }
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, Math.max(3200, Math.min(7000, 1800 + String(msg).length * 90))); t.onclick = function () { clearTimeout(toastT); t.hidden = true; }; }      // 글이 길수록 오래 (3~7초), 누르면 바로 닫힘

  // ------------------------------------------------------------ 겹창
  var layer = $('#layer');
  function closeLayer() { if (layer.querySelector('.bdv')) setTimeout(syncBar, 0); layer.hidden = true; layer.className = 'layer'; layer.innerHTML = ''; layer.onclick = null; layer.style.height = ''; layer.style.bottom = ''; layer.style.transform = ''; }
  layer.addEventListener('click', function (e) { if (e.target === layer || e.target.classList.contains('ghost')) closePop(); });
  var hapEl = null;
  function haptic(force) {
    try {
      if (navigator.vibrate && navigator.vibrate(10)) return;
      var ae = document.activeElement; if (!force && ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) return;      // 글 쓰는 중엔 안 함 (키보드 내려감)
      if (hapEl && !hapEl.isConnected) hapEl = null;
      if (!hapEl) {
        hapEl = document.createElement('label'); hapEl.setAttribute('aria-hidden', 'true');
        hapEl.style.cssText = 'position:fixed;left:-200px;top:0;opacity:0;pointer-events:none';
        var i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1;
        hapEl.appendChild(i); document.body.appendChild(hapEl);
      }
      hapEl.click();
    } catch (e) {}
  }
  var MI = {
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    reply: '<path d="M9.5 7 4.5 12l5 5"/><path d="M5 12h9a5.5 5.5 0 0 1 5.5 5.5V19"/>',
    branch: '<circle cx="7" cy="5.5" r="2"/><circle cx="7" cy="18.5" r="2"/><circle cx="17" cy="8.5" r="2"/><path d="M7 7.5v9M17 10.5c0 4-10 2.5-10 6"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/>',
    bm: '<path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.5a1 1 0 0 1 1-1z"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
    edit: '<path d="M4.5 19.5l1-4L15 6a2 2 0 0 1 3 3l-9.5 9.5z"/><path d="M13.5 7.5l3 3"/>',
    del: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
    chat: '<path d="M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-3.5 3v-3H7a3 3 0 0 1-3-3z"/>',
    user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
    redo: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4"/>',
    cap: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>',
    star: '<path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 16.3l-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z"/>',
    out: '<path d="M10 5H6a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 6 19h4"/><path d="M14 8l4 4-4 4M18 12H9"/>',
    pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/>'
  };
  var REACTS = ['❤️', '😂', '😮', '😢', '👍', '🔥'], reactFor = null;
  function popMenu(src, items) {
    var rb = src.getBoundingClientRect(), W = src.offsetWidth, H = src.offsetHeight;
    var Z = parseFloat(getComputedStyle(layer).zoom) || 1, IW = innerWidth / Z, IH = innerHeight / Z;   // PC는 화면을 줄여놔서 좌표도 맞춰줌
    var r = { left: (rb.left + rb.width / 2) / Z - W / 2, top: (rb.top + rb.height / 2) / Z - H / 2, width: W, height: H };
    r.right = r.left + W; r.bottom = r.top + H;
    layer.className = 'layer pop'; layer.innerHTML = ''; layer.hidden = false;
    var ghost = src.cloneNode(true); ghost.classList.add('ghost'); ghost.classList.remove('pressing');
    var cs = getComputedStyle(src), keep = ['background-color', 'background-image', 'background-size', 'color', 'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius', 'padding', 'font-size', 'line-height', 'font-family', 'white-space', 'border-style', 'border-width', 'border-color', 'border-image-source', 'border-image-slice', 'border-image-width', 'border-image-repeat', 'box-sizing', 'aspect-ratio', 'display', 'flex-direction', 'align-items', 'justify-content', 'gap', 'text-align', 'overflow'];
    var gt = ''; for (var gi = 0; gi < cs.length; gi++) { var gk = cs[gi]; if (/^(position|left|top|right|bottom|inset|width|height|min-|max-|margin|transform|transition|animation|z-index)/.test(gk)) continue; gt += gk + ':' + cs.getPropertyValue(gk) + ';'; }
    ghost.style.cssText = gt + 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;min-height:' + r.height + 'px;height:auto;max-width:none';      // 글자가 넘치면 말풍선이 같이 늘어나게
    ghost.style.boxSizing = 'border-box'; ghost.style.border = cs.border; ghost.style.overflow = 'visible';
    (function () {        // 안쪽(인용, 글자 등)도 원래 모양 그대로: 계산된 스타일을 하나하나 옮김
      var a = src.querySelectorAll('*'), b = ghost.querySelectorAll('*');
      for (var i = 0; i < a.length && i < b.length; i++) {
        var c = getComputedStyle(a[i]), t = '';
        for (var j = 0; j < c.length; j++) { var k = c[j]; if (k === 'transform' || k.indexOf('transition') === 0 || k.indexOf('animation') === 0) continue; t += k + ':' + c.getPropertyValue(k) + ';'; }
        b[i].style.cssText = t;
      }
    })();
    var mine = !!src.closest('.row.me');
    if (!src.closest('.row')) ghost.classList.add('rowghost');
    var card = document.createElement('div'); card.className = 'popcard';
    var rf = reactFor;
    if (rf) {
      var bar = document.createElement('div'); bar.className = 'rbar';
      var cur = rf.react || (rf.fav ? '❤️' : '');
      REACTS.forEach(function (em) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'em' + (cur === em ? ' on' : ''); b.textContent = em;
        b.onclick = function () { haptic(); closePop(); setReact(rf.id, cur === em ? '' : em); }; bar.appendChild(b);
      });
      var plus = document.createElement('button'); plus.type = 'button'; plus.className = 'em more'; plus.setAttribute('aria-label', '다른 이모지');
      plus.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg>';
      plus.onclick = function () { closePop(function () { pickEmoji(rf.id); }); }; bar.appendChild(plus);
      card.appendChild(bar);
    }
    items.forEach(function (it) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'pi' + (it.del ? ' del' : '') + (it.on ? ' on' : '');
      b.innerHTML = '<span></span><svg viewBox="0 0 24 24">' + MI[it.icon] + '</svg>'; b.firstChild.textContent = it.label;
      b.onclick = function () { closePop(it.run); }; card.appendChild(b);
    });
    layer.appendChild(ghost); layer.appendChild(card);
    var ch = items.length * 48 + 8 + (rf ? 56 : 0), below = r.bottom + 10 + ch < IH - 20;
    var top = below ? r.bottom + 10 : Math.max(20, r.top - 10 - ch);
    card.style.top = top + 'px';
    var cw = card.offsetWidth || 260, mid = src.classList.contains('actl');        // 화면 밖으로 안 나가게 (지문은 가운데)
    if (mid) card.style.left = Math.min(Math.max(12, (r.left + r.right) / 2 - cw / 2), IW - 12 - cw) + 'px';
    else if (mine) card.style.right = Math.min(Math.max(12, IW - r.right), IW - 12 - cw) + 'px'; else card.style.left = Math.min(Math.max(12, r.left), IW - 12 - cw) + 'px';
    card.style.transformOrigin = (below ? 'top ' : 'bottom ') + (mid ? 'center' : mine ? 'right' : 'left');
    requestAnimationFrame(function () { layer.classList.add('in'); });
  }
  function closePop(after) {
    var go = function () { closeLayer(); if (after) after(); };
    if (!layer.classList.contains('pop')) { go(); return; }
    layer.classList.remove('in'); setTimeout(go, 140);
  }
  function menu(items) {
    layer.className = 'layer'; layer.innerHTML = '<div class="sheet"><i class="grab"></i></div>'; layer.hidden = false;
    var sh = $('.sheet', layer); swipeDown(sh, null, closeLayer);
    items.forEach(function (it) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'mi' + (it.del ? ' del' : ''); b.textContent = it.label;
      b.onclick = function () { closeLayer(); it.run(); }; sh.appendChild(b);
    });
  }
  function ask(title, text, okLabel, danger) {
    return new Promise(function (res) {
      layer.className = 'layer mid';
      layer.innerHTML = '<div class="box"><h3></h3><p></p><div class="acts"><button class="btn" type="button">취소</button><button class="btn pri" type="button"></button></div></div>';
      $('h3', layer).textContent = title; $('p', layer).textContent = text || ''; if (!text) $('p', layer).remove();
      var bs = layer.querySelectorAll('.acts button'); bs[1].textContent = okLabel || '확인';
      if (danger) bs[1].style.background = '#c0524a';
      layer.hidden = false;
      bs[0].onclick = function () { closeLayer(); res(false); };
      bs[1].onclick = function () { closeLayer(); res(true); };
    });
  }
  function editLine(title, value) {
    return new Promise(function (res) {
      layer.className = 'layer mid';
      layer.innerHTML = '<div class="box"><h3></h3><input class="eline" enterkeyhint="done"><div class="acts"><button class="btn" type="button">취소</button><button class="btn pri" type="button">저장</button></div></div>';
      $('h3', layer).textContent = title;
      var ip = $('input', layer); ip.value = value; layer.hidden = false; ip.focus();
      var bs = layer.querySelectorAll('.acts button');
      bs[0].onclick = function () { closeLayer(); res(null); };
      bs[1].onclick = function () { var v = ip.value; closeLayer(); res(v); };
      ip.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); bs[1].onclick(); } };
    });
  }
  function editBox(title, value, small) {
    return new Promise(function (res) {
      layer.className = 'layer mid';
      layer.innerHTML = '<div class="box' + (small ? ' ebs' : '') + '"><h3></h3><textarea></textarea><div class="acts"><button class="btn" type="button">취소</button><button class="btn pri" type="button">저장</button></div></div>';
      $('h3', layer).textContent = title;
      var ta = $('textarea', layer); ta.value = value; layer.hidden = false; var gmax = small ? 140 : innerHeight * 0.5; grow(ta, gmax); ta.focus();
      ta.oninput = function () { grow(ta, gmax); };
      var bs = layer.querySelectorAll('.acts button');
      bs[0].onclick = function () { closeLayer(); res(null); };
      bs[1].onclick = function () { var v = ta.value; closeLayer(); res(v); };
    });
  }

  // ------------------------------------------------------------ 오류
  function fail(e) {
    var c = e && e.code, s = e && e.status;
    if (c === 'notoken' || c === 'nokey' || c === 'badkey') { toast(e.message); showSetup(); return; }
    if (s === 401 || s === 403 || s === 404) { toast('토큰 권한(Contents·Actions 읽기/쓰기)을 확인해 주세요'); return; }
    toast((e && e.message) || '문제가 생겼습니다');
  }

  // ------------------------------------------------------------ 시작 · 설치
  function showSetup() {
    ready = false;
    ['#vFriends', '#vRooms', '#vChat', '#vCall', '#vFace', '#vLetter', '#vSet', '#tabs'].forEach(function (s) { $(s).hidden = true; });
    $('#setup').hidden = false;
        $('#tokIn').value = Core.token();
    $('#stepNewKey').hidden = $('#stepOldKey').hidden = true;
    if (Core.token()) checkRepo();
  }
  $('#tokOk').onclick = async function () {
    var v = $('#tokIn').value.trim(); if (!v) return;
    Core.token(v);
    try { await Core.api(''); } catch (e) { Core.token(''); toast('저장소에 접근을 못 합니다. 토큰을 확인해 주세요'); return; }
    checkRepo();
  };
  async function checkRepo() {
    var res;
    try { res = await Core.api('/contents/' + CFG, { raw: true }); } catch (e) { fail(e); return; }
    if (res.status === 404) { $('#stepNewKey').hidden = false; $('#stepOldKey').hidden = true; }
    else { $('#stepOldKey').hidden = false; $('#stepNewKey').hidden = true; }
  }
  var madeKey = '';
  $('#mkKey').onclick = function () { madeKey = Core.newKey(); $('#keyShow').textContent = madeKey; $('#keyBox').hidden = false; $('#mkKey').hidden = $('#haveKey').hidden = true; $('#keyDone').scrollIntoView({ block: 'center' }); };
  $('#haveKey').onclick = function () { $('#stepNewKey').hidden = true; $('#stepOldKey').hidden = false; $('#keyIn').focus(); };
  $('#keyCopy').onclick = function () { navigator.clipboard.writeText(madeKey).then(function () { toast('복사했습니다'); }, function () { toast('길게 눌러 직접 복사해 주세요'); }); };
  $('#keyDone').addEventListener('click', function () { if (!madeKey) return; Core.keyText(madeKey); start('vSet'); });
  $('#keyOk').onclick = async function () {
    var v = $('#keyIn').value.trim(); if (!v) return;
    Core.keyText(v);
    try { await Core.readJSON(CFG, {}); } catch (e) { Core.keyText(''); toast(e.code === 'badkey' ? '열쇠가 맞지 않습니다' : (e.message || '확인 실패')); return; }
    start('vRooms');
  };

  async function start(tab) {
    $('#setup').hidden = true; $('#tabs').hidden = false; ready = true; setTimeout(tagPush, 4000); setTimeout(pullRead, 1500); setInterval(function () { if (document.visibilityState === 'visible') pullRead(); }, 90000);
    document.documentElement.classList.add('boot');      // 불러오기 전엔 목록 안 보이게 (이름이 'AI'로 뜨는 거 막기)
    go(SOLO ? 'vChat' : HOMPY ? 'vInsta' : (tab || 'vRooms'));
    try { await load(); } finally { document.documentElement.classList.remove('boot'); }
    if (HOMPY) { go('vInsta'); return; }      // 설정 읽은 다음에 다시 (이름 · 공유 암호)
    if (SOLO) {
      await openRoom(SOLO);
      if (RINGQ) { var rm = (store.chat || []).filter(function (x) { return x.ring === RINGQ; })[0]; if (rm) ringIn(SOLO, rm); }
      else if (/[?&]call=1/.test(location.search)) setTimeout(function () { startCall(); }, 200);
      return;
    }
    if (!cfg.prompt || !cfg.prompt.character) go('vSet');
  }
  async function load() {
    try {
      var r = await Promise.all([Core.readJSON(CFG, {}), Core.readJSON(CHAT, EMPTY()), Core.readJSON(PLAN, { items: [] }).catch(function () { return { data: { items: [] } }; })]);
      cfg = r[0].data || {}; setStore('main', r[1].data); plan = (r[2] && r[2].data) || { items: [] }; plan.items = plan.items || [];
      loadUstk().then(function () { if (USTK.length && ready) renderChat(); });
      Core.readJSON(THEME, null).then(function (x) { var d = x.data; ktData = d && !d.off && d.send ? d : null; ktheme = ktLocalOff() ? null : ktData; applyKT(); if (curTab === 'vSet') ktInfo(); }).catch(function () {});
      if (room !== 'main') setStore(room, (await Core.readJSON(RP(room), EMPTY())).data);
      if (!SOLO) await Promise.all(roomList().map(function (x) { return x.id; }).filter(function (id) { return id !== 'main' && !stores[id]; }).map(function (id) {      // 목록 순서가 처음부터 맞게 다 읽고 그림
        return Core.readJSON(RP(id), EMPTY()).then(function (x) { setStore(id, x.data); }).catch(function () {});
      }));
    } catch (e) { fail(e); return; }
    renderAll(); if (curTab === 'vChat' || wide()) renderChat(true);
    catchUp('main'); if (room !== 'main') catchUp(room);
    routeHash(); setTimeout(checkOpenNote, 400);
    if (canPush() && Notification.permission === 'granted') navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  async function reloadRoom(r) {
    try { setStore(r, (await Core.readJSON(RP(r), EMPTY())).data); } catch (e) { fail(e); return; }
    if (r === room) renderChat();
    if (r === 'main') { renderLetters(); if (curTab === 'vSet') fillMemory(); }
    if (curTab === 'vRooms') renderRooms();
  }
  function reloadChat() { return reloadRoom(room); }
  function renderAll() { renderHead(); renderChat(true); renderLetters(); renderSettings(); renderRooms(); }

  // ------------------------------------------------------------ 모드 · 카톡 테마
  var THEME = 'data/theme.json', ktheme = null, ktData = null;
  function ktLocalOff() { try { return localStorage.getItem('cherry_kt_off') === '1'; } catch (e) { return false; } }
  var PALS = [['cherry', '체리', '#fbf7f1', '#dfe8f3', '#8c1c20'], ['ink', '먹', '#f6f6f4', '#ebebe8', '#2a2a2a'], ['navy', '밤바다', '#f3f5f8', '#e2e8f1', '#24395e'], ['sky', '하늘', '#f4f9fe', '#e3f1fc', '#4fa3e3'], ['forest', '숲', '#f4f6f1', '#e2ebde', '#2f5a3a'],
    ['teal', '청록', '#f2f6f5', '#dfeae8', '#1f5f5b'], ['mocha', '모카', '#f7f3ee', '#ece3d8', '#6b4a36'], ['violet', '라벤더', '#f5f4f8', '#e7e4f0', '#4b3f72'], ['olive', '올리브', '#f5f4ec', '#e8e6d6', '#5c5a2e']];
  function pal() { try { return localStorage.getItem('cherry_pal') || 'cherry'; } catch (e) { return 'cherry'; } }
  function setPal(k) {
    try { if (k === 'cherry') localStorage.removeItem('cherry_pal'); else localStorage.setItem('cherry_pal', k); } catch (e) {}
    if (k === 'cherry') delete document.documentElement.dataset.pal; else document.documentElement.dataset.pal = k;
    syncBar();
  }
  try { if (pal() !== 'cherry') document.documentElement.dataset.pal = pal(); } catch (e) {}
  function mode() { try { return localStorage.getItem('cherry_mode') || 'auto'; } catch (e) { return 'auto'; } }
  // 맨 위 상태바 색 = 지금 화면 윗부분 색
  function syncBar() {
    requestAnimationFrame(function () {
      var v = document.querySelector('.view:not([hidden])'), el = v && v.querySelector('.top'), c = '';
      if (PC) {        // PC: 창 조절 버튼은 오른쪽 위에 있으니 그 밑에 있는 화면 색으로
        var tb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tbh')) || 32, hits = document.elementsFromPoint(innerWidth - 60, tb + 24), hit = null, hv = null;
        for (var hi = 0; hi < hits.length; hi++) { hv = hits[hi].closest('.view'); if (hv) { hit = hits[hi]; break; } }
        if (hv) { v = hv; el = hv.querySelector('.top') || hit; }
      }
      var co = !PC && (document.querySelector('.callov:not(.mini):not(.out)') || document.querySelector('.layer:not([hidden]) .bdv .top'));        // 통화 화면이 덮고 있으면 그 색으로 (밝은 상단바가 어두운 통화 화면 위에 따로 뜨지 않게)
      [co, el, v, document.body].some(function (x) { if (!x) return false; var b = getComputedStyle(x).backgroundColor; if (b && b !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(b)) { c = b; return true; } return false; });
      if (!c) return;
      if (!/^(rgb|#)/.test(c)) try {        // color-mix 같은 건 color(srgb 0.9 …)로 나와서 PC 앱이 검정으로 읽음 → rgb로
        var cv = syncBar.cv || (syncBar.cv = document.createElement('canvas')); cv.width = cv.height = 1;
        var cx = cv.getContext('2d', { willReadFrequently: true }); cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
        var px = cx.getImageData(0, 0, 1, 1).data; c = 'rgb(' + px[0] + ', ' + px[1] + ', ' + px[2] + ')';
      } catch (e) {}
      document.querySelectorAll('meta[name=theme-color]').forEach(function (m) { m.setAttribute('content', c); });
    });
  }
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncBar); } catch (e) {}
  function setMode(m) {
    try { if (m === 'auto') localStorage.removeItem('cherry_mode'); else localStorage.setItem('cherry_mode', m); } catch (e) {}
    if (m === 'auto') delete document.documentElement.dataset.mode; else document.documentElement.dataset.mode = m;
    syncBar();
  }
  function loadScript(src) {
    return new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = function () { rej(new Error('불러오기 실패')); }; document.head.appendChild(sc); });
  }
  function imgSize(url) { return new Promise(function (res) { var i = new Image(); i.onload = function () { res([i.naturalWidth, i.naturalHeight]); }; i.onerror = function () { res([0, 0]); }; i.src = url; }); }
  function cssColor(v) {
    v = String(v || '').trim().replace(/;$/, '');
    if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) return v;
    if (/^#[0-9a-f]{8}$/i.test(v)) return v;
    if (/^rgba?\([\d\s.,%]+\)$/i.test(v)) return v;
    return '';
  }
  async function readKTheme(file) {
    if (!window.JSZip) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');
    var zip = await JSZip.loadAsync(file);
    var names = Object.keys(zip.files);
    var cssName = names.find(function (n) { return /(^|\/)KakaoTalkTheme\.css$/i.test(n); }) || names.find(function (n) { return /\.css$/i.test(n); });
    if (!cssName) throw new Error('KakaoTalkTheme.css가 없습니다. iOS용 .ktheme인지 확인해 주세요');
    var css = await zip.file(cssName).async('string');
    var base = cssName.slice(0, cssName.lastIndexOf('/') + 1);
    var st = {};
    css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([A-Za-z0-9_-]+)\s*\{([^}]*)\}/g, function (_, nm, body) {
      var o = st[nm] = st[nm] || {};
      body.split(';').forEach(function (d) { var i = d.indexOf(':'); if (i > 0) o[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).trim(); });
      return '';
    });
    async function img(ref) {
      var m = /'([^']+)'|"([^"]+)"/.exec(ref || ''); if (!m) return null;
      var raw = (m[1] || m[2]).replace(/^.*\//, ''), stem = raw.replace(/\.(png|jpe?g)$/i, ''), ext = (/\.(png|jpe?g)$/i.exec(raw) || ['', 'png'])[1];
      var want = [[stem + '@3x.' + ext, 3], [stem + '@2x.' + ext, 2], [raw, 2]];
      for (var k = 0; k < want.length; k++) {
        var hit = names.find(function (n) { return n.toLowerCase() === (base + 'Images/' + want[k][0]).toLowerCase() || n.toLowerCase().endsWith('/' + want[k][0].toLowerCase()) || n.toLowerCase() === want[k][0].toLowerCase(); });
        if (hit) {
          var mime = /jpe?g$/i.test(hit) ? 'image/jpeg' : 'image/png';
          var url = 'data:' + mime + ';base64,' + await zip.file(hit).async('base64');
          var sz = await imgSize(url);
          var pts = (ref.match(/(-?\d+(?:\.\d+)?)px/g) || []).map(parseFloat);
          return { url: url, scale: want[k][1], w: sz[0], h: sz[1], x: pts[0], y: pts[1] };
        }
      }
      return null;
    }
    function insets(v, d) { var n = (v || '').match(/-?\d+(?:\.\d+)?/g); return n && n.length >= 4 ? n.slice(0, 4).map(Number) : d; }
    async function bubble(nm, dIns) {
      var o = st[nm] || {};
      return {
        first: await img(o['-ios-background-image']), group: await img(o['-ios-group-background-image']),
        ins: insets(o['-ios-title-edgeinsets'], dIns), gins: insets(o['-ios-group-title-edgeinsets'], insets(o['-ios-title-edgeinsets'], dIns)),
        color: cssColor(o['-ios-text-color']), unread: cssColor(o['-ios-unread-text-color'])
      };
    }
    var bg = st['BackgroundStyle-ChatRoom'] || {}, ib = st['InputBarStyle-Chat'] || {}, mf = st['ManifestStyle'] || {};
    var t = {
      name: (mf['-kakaotalk-theme-name'] || '').replace(/['"]/g, '') || file.name.replace(/\.(ktheme|zip)$/i, ''),
      bg: cssColor(bg['background-color']), bgImg: (await img(bg['-ios-background-image'])) || null,
      send: await bubble('MessageCellStyle-Send', [10, 10, 7, 12]),
      recv: await bubble('MessageCellStyle-Receive', [10, 16, 7, 10]),
      input: { bg: cssColor(ib['background-color']), sendBg: cssColor(ib['-ios-send-normal-background-color']), sendFg: cssColor(ib['-ios-send-normal-foreground-color']), btn: cssColor(ib['-ios-button-normal-foreground-color']) }
    };
    if (t.bgImg) t.bgImg = { url: t.bgImg.url };
    var u = async function (ref) { var x = await img(ref); return x ? x.url : ''; };
    var tb = st['TabBarStyle-Main'] || {}, hd = st['HeaderStyle-Main'] || {}, mv = st['MainViewStyle-Primary'] || {}, mv2 = st['MainViewStyle-Secondary'] || {},
      sec = st['SectionTitleStyle-Main'] || {}, ft = st['FeatureStyle-Primary'] || {}, af = st['ButtonStyle-AddFriend'] || {}, dp = st['DefaultProfileStyle'] || {};
    var tabs = {};
    for (var tk of ['friends', 'chats', 'now', 'call', 'more']) {
      tabs[tk] = [await u(tb['-ios-' + tk + '-normal-icon-image']), await u(tb['-ios-' + tk + '-selected-icon-image'])];
    }
    var profs = [], pm, pre = /'([^']+)'|"([^"]+)"/g;
    while ((pm = pre.exec(dp['-ios-profile-images'] || ''))) { var pu = await u("'" + (pm[1] || pm[2]) + "'"); if (pu) profs.push(pu); }
    t.main = {
      bg: cssColor(mv['background-color']), bgImg: await u(mv['-ios-background-image']), bg2: cssColor(mv2['background-color']),
      title: cssColor(mv['-ios-text-color']), desc: cssColor(mv['-ios-description-text-color']), para: cssColor(mv['-ios-paragraph-text-color']),
      sel: cssColor(mv['-ios-selected-background-color']), header: cssColor(hd['-ios-text-color']), section: cssColor(sec['-ios-text-color']),
      feature: cssColor(ft['-ios-text-color']), tabBg: cssColor(tb['background-color']), tabImg: await u(tb['-ios-background-image']),
      tabs: tabs, addFriend: await u(af['-ios-image']), profiles: profs
    };
    if (!t.send.first && !t.recv.first && !t.bg && !t.bgImg) throw new Error('이 테마에서 채팅방 꾸밈을 못 찾았습니다');
    return t;
  }
  function bubbleCSS(sel, b, im, ins) {
    var r = sel + '{' + (b.color ? 'color:' + b.color + ';' : '');
    if (!im || !im.w) return r + '}';
    var s = im.scale, x = isFinite(im.x) ? im.x : Math.floor(im.w / s / 2), y = isFinite(im.y) ? im.y : Math.floor(im.h / s / 2);
    var T = Math.round(y * s), L = Math.round(x * s), Rr = Math.max(0, im.w - L - 1), Bb = Math.max(0, im.h - T - 1);
    // 카톡 인셋은 top left bottom right 순서
    return r + 'background:none!important;border-radius:0!important;border-style:solid;border-color:transparent;padding:0;'
      + 'border-width:' + ins[0] + 'px ' + ins[3] + 'px ' + ins[2] + 'px ' + ins[1] + 'px;'
      + 'border-image-source:url("' + im.url + '");border-image-slice:' + T + ' ' + Rr + ' ' + Bb + ' ' + L + ' fill;'
      + 'border-image-width:' + (T / s) + 'px ' + (Rr / s) + 'px ' + (Bb / s) + 'px ' + (L / s) + 'px;border-image-repeat:stretch;'
      + 'min-height:' + Math.ceil(im.h / s) + 'px;min-width:' + Math.ceil(im.w / s) + 'px}'

  }
  // 테마 글자색이 배경이랑 너무 비슷하면 진한 색으로 (흰 바탕에 하늘색 아이콘 같은 경우)
  function lum(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null;
    var n = parseInt(m[1], 16), ch = [n >> 16 & 255, n >> 8 & 255, n & 255].map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
    return .2126 * ch[0] + .7152 * ch[1] + .0722 * ch[2];
  }
  function readable(fg, bg, fallback) {
    var a = lum(fg), b = lum(bg); if (a === null || b === null) return fg;
    var r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    return r < 2.2 ? fallback : fg;
  }
  function applyKT() {
    var el = $('#ktStyle'), t = ktheme; if (!el) return;
    if (t && t.main) document.documentElement.dataset.mode = 'light'; else setMode(mode());
    if (ready) setTimeout(function () { renderHead(); renderChat(); renderRooms(); renderFriends(); }, 0);
    document.documentElement.classList.toggle('kt', !!(t && t.send));
    if (!t) { el.textContent = ''; syncBar(); return; }
    var c = '';
    if (t.bg || t.bgImg) c += '#log{' + (t.bg ? 'background-color:' + t.bg + ';' : '') + (t.bgImg ? 'background-image:url("' + t.bgImg.url + '");background-size:cover;background-position:center;' : '') + '}';
    c += bubbleCSS('.row.me.first .b', t.send, t.send.first, t.send.ins);
    c += bubbleCSS('.row.me:not(.first) .b', t.send, t.send.group || t.send.first, t.send.group ? t.send.gins : t.send.ins);
    c += bubbleCSS('.row.him.first .b', t.recv, t.recv.first, t.recv.ins);
    c += bubbleCSS('.row.him:not(.first) .b', t.recv, t.recv.group || t.recv.first, t.recv.group ? t.recv.gins : t.recv.ins);
    // 테마 말풍선은 왼쪽에 장식 자리가 있어서 프사와 너무 떨어져 보임 → 그만큼 당김
    if (t.recv.first) c += '.row.him .b,.row.him .pcard,.row.him .photo,.row.him .money{margin-left:-12px}';
    if (t.send.first) c += '.row.me .b,.row.me .pcard,.row.me .photo,.row.me .money{margin-right:-12px}';
    // 반응 배지: 테마 말풍선은 글자 칸 바깥에 테두리 그림이 있어서 그만큼 밖으로
    var gi = function (b) { return (b.gins || b.ins || [0, 0, 0, 0]); };
    if (t.recv.first) c += '.row.him .b .fav,.row.him .pcard .fav{top:' + -(gi(t.recv)[0] + 9) + 'px;right:' + -((t.recv.ins || gi(t.recv))[3] + 9) + 'px}';
    if (t.send.first) c += '.row.me .b .fav,.row.me .pcard .fav{top:' + -(gi(t.send)[0] + 9) + 'px;left:' + -((t.send.ins || gi(t.send))[1] + 9) + 'px}';
    if (t.input) {
      var ink = (t.main && t.main.title) || '#222', pillBg = t.input.bg || '#fff';
      if (t.input.bg) c += '#fChat{background:' + t.input.bg + '}';
      if (t.input.sendBg) c += '#fChat .send:not(:disabled){background:' + t.input.sendBg + '}';
      if (t.input.sendFg || t.input.sendBg) c += '#fChat .send:not(:disabled){color:' + readable(t.input.sendFg || '#fff', t.input.sendBg || pillBg, ink) + '}';
      if (t.input.btn) c += '#fChat .plus{color:' + readable(t.input.btn, pillBg, ink) + '}';
    }
    c += '.typing .b i{background:currentColor;opacity:.5}';
    if (t.send.unread) c += '.unr{color:' + t.send.unread + '}';
    if (t.bg || t.bgImg) c += '#vChat>.top{background:' + (t.bg || 'var(--bar)') + ';border-bottom-color:transparent}';
    if (t.input && t.input.bg) c += '#fChat{background:transparent}#fChat .pill{background:' + t.input.bg + '}';
    var mm = t.main || {};
    var v = [];
    if (mm.bg) v.push('--bg:' + mm.bg);
    if (mm.title) v.push('--ink:' + mm.title, '--sub:color-mix(in srgb,' + mm.title + ' 55%,' + (mm.bg || '#fff') + ')', '--av:' + (mm.header || mm.title));
    if (mm.feature || mm.header) v.push('--acc:' + (mm.feature || mm.header));
    if (mm.sel) v.push('--chip:' + mm.sel, '--line:' + mm.sel, '--field:' + mm.sel);
    if (mm.bg2 || mm.bg) v.push('--bar:' + (mm.bg2 || mm.bg));
    if (v.length) c += ':root,:root[data-mode]{' + v.join(';') + '}';
    if (mm.bg || mm.bgImg) c += '#vFriends,#vRooms,#vLetter,#vSet{' + (mm.bg ? 'background-color:' + mm.bg + ';' : '') + (mm.bgImg ? 'background-image:url("' + mm.bgImg + '");background-size:cover;background-position:center top;' : '') + '}'
      + '#vFriends>.top,#vRooms>.top,#vLetter>.top,#vSet>.top{background:transparent;border-bottom-color:transparent}';
    if (mm.header) c += '.top .ttl,.top .ic{color:' + mm.header + '}';
    if (mm.desc) c += '.frow .ft span{color:' + mm.desc + '}';
    if (mm.para) c += '.room .rt span{color:' + mm.para + '}';
    if (mm.section) c += '.fsub{color:' + mm.section + '}';
    if (mm.sel) c += '.frow:active,.room:active,.lrow:active{background:' + mm.sel + '}';
    if (mm.tabBg || mm.tabImg) c += '.tabs{' + (mm.tabBg ? 'background-color:' + mm.tabBg + ';' : '') + (mm.tabImg ? 'background-image:url("' + mm.tabImg + '");background-size:cover;background-position:center top;' : '') + 'border-top-color:transparent}';
    var tmap = { vFriends: 'friends', vRooms: 'chats', vFace: 'now', vInsta: 'call', vSet: 'more' }, anyTab = false;
    var allTab = Object.keys(tmap).every(function (tab) { return ((mm.tabs || {})[tmap[tab]] || [])[0]; });   // 다섯 개 다 있을 때만 테마 아이콘 (섞이면 크기가 제각각)
    Object.keys(tmap).forEach(function (tab) {
      var pair = (mm.tabs || {})[tmap[tab]] || []; if (!pair[0] || !allTab) return; anyTab = true;
      c += '.tabs button[data-tab=' + tab + ']{background-image:url("' + pair[0] + '")}';
      if (pair[1]) c += '.tabs button[data-tab=' + tab + '][aria-current=true]{background-image:url("' + pair[1] + '")}';
    });
    if (anyTab) c += '.tabs button{background-repeat:no-repeat;background-position:center 4px;background-size:38px 38px;min-height:50px}.tabs button svg,.tabs button span{visibility:hidden}';
    if (mm.addFriend) c += '#fAdd svg{display:none}#fAdd{background:url("' + mm.addFriend + '") center/contain no-repeat;width:42px}';
    c += '.av.kdef{background:transparent!important}';

    el.textContent = c; syncBar();
  }
  function ktInfo() {
    var box = $('#ktInfo'); if (!box) return;
    if (!ktheme) { box.innerHTML = '<span class="note">기본 체리톡</span>'; return; }
    var sw = function (im, bg) { return '<span class="sw2" style="' + (im ? 'background-image:url(&quot;' + im.url + '&quot;);background-size:contain;background-repeat:no-repeat;' : '') + (bg ? 'background-color:' + bg : '') + '"></span>'; };
    box.innerHTML = sw(ktheme.bgImg, ktheme.bg) + sw(ktheme.recv.first) + sw(ktheme.send.first) + '<span></span>';
    box.lastChild.textContent = ktheme.name || '카톡 테마';
  }

  // ------------------------------------------------------------ 알림
  var PUSH = 'data/push.json';
  function canPush() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function standalone() { return (window.navigator.standalone === true) || matchMedia('(display-mode: standalone)').matches; }
  function pushInfo() {
    var n = $('#pushNote'), b = $('#pushOn'); if (!n) return;
    if (!canPush()) { n.textContent = standalone() ? '이 기기는 웹 알림을 지원하지 않습니다' : '홈 화면에 추가한 앱에서 켤 수 있습니다'; b.hidden = true; return; }
    var p = Notification.permission;
    n.textContent = p === 'granted' ? '켜져 있습니다' : p === 'denied' ? '아이폰 설정 → 알림 → 체리톡에서 허용해 주세요' : '꺼져 있습니다';
    b.hidden = p === 'denied'; b.textContent = p === 'granted' ? '다시 연결' : '알림 켜기';
  }
  function b64u(u8) { return Core.b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  async function enablePush() {
    if (!canPush()) { pushInfo(); return; }
    var b = $('#pushOn'), step = '권한';
    var note = function (t) { var n = $('#pushNote'); if (n) n.textContent = t; };
    try {
      var perm = Notification.permission === 'granted' ? 'granted' : await new Promise(function (res) {
        var r = Notification.requestPermission(function (x) { res(x); }); if (r && r.then) r.then(res);
      });
      if (perm !== 'granted') { toast('알림이 허용되지 않았습니다'); return; }
      if (b) b.disabled = true;
      step = '서비스 워커'; note('연결하는 중');
      var reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
      if (!reg.active) {
        await new Promise(function (res, rej) {
          var w = reg.installing || reg.waiting, to = setTimeout(function () { rej(new Error('서비스 워커가 켜지지 않습니다')); }, 15000);
          if (!w) { clearTimeout(to); res(); return; }
          w.addEventListener('statechange', function () { if (w.state === 'activated') { clearTimeout(to); res(); } if (w.state === 'redundant') { clearTimeout(to); rej(new Error('서비스 워커 설치 실패')); } });
        });
      }
      step = '열쇠';
      var box = (await Core.readJSON(PUSH, {})).data || {}, vapid = box.vapid;
      if (!vapid || !vapid.pub || !vapid.priv) {
        var kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        vapid = { pub: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))), priv: b64u(new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey))) };
      }
      step = '구독';
      var old = await reg.pushManager.getSubscription(); if (old) { try { await old.unsubscribe(); } catch (e) {} }
      var sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Core.unb64(vapid.pub) });
      var sj = sub.toJSON(); sj.dev = DEV; step = '저장';
      await Core.modifyJSON(PUSH, {}, function (d) {
        d.vapid = (d.vapid && d.vapid.priv) ? d.vapid : vapid;
        d.subs = (d.subs || []).filter(function (x) { return x.endpoint !== sj.endpoint; }).slice(-4).concat([sj]);
        return d;
      }, '알림');
      toast('알림 켰습니다');
    } catch (e) { toast('알림을 못 켰습니다 (' + step + '): ' + (e.message || e.name || '')); }
    finally { if (b) b.disabled = false; pushInfo(); }
  }
  async function tagPush() {      // 전에 켠 알림 구독에도 이 기기 표시 붙이기 (한 번)
    try {
      if (!canPush() || Notification.permission !== 'granted' || localStorage.getItem('cherry_pushdev') === DEV) return;
      var reg = await navigator.serviceWorker.getRegistration(); var sub = reg && await reg.pushManager.getSubscription(); if (!sub) return;
      var ep = sub.endpoint, box = (await Core.readJSON(PUSH, {})).data || {};
      if ((box.subs || []).some(function (x) { return x.endpoint === ep && x.dev === DEV; })) { localStorage.setItem('cherry_pushdev', DEV); return; }
      if (!(box.subs || []).some(function (x) { return x.endpoint === ep; })) return;
      await Core.modifyJSON(PUSH, {}, function (d) { (d.subs || []).forEach(function (x) { if (x.endpoint === ep) x.dev = DEV; }); return d; }, '알림 기기');
      localStorage.setItem('cherry_pushdev', DEV);
    } catch (e) {}
  }
  function routeHash() {
    var h = location.hash || '';
    if (h === '#room-insta') { go('vInsta'); history.replaceState(null, '', location.pathname); }
    else if (h.indexOf('#room-') === 0) { openRoom(decodeURIComponent(h.slice(6))); history.replaceState(null, '', location.pathname); }
    else if (h === '#letter') { go('vLetter'); history.replaceState(null, '', location.pathname); }
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) {
    var d = e.data || {}; if (!ready) return;
    if (d.banner) inBanner(d.banner);
    if (d.push) { if (d.data) mergePush(d.data); else peek(d.push, true); return; }
    if (d.push === 'insta' || d.open === 'insta') { if (d.open) { closeLayer(); go('vInsta'); } loadInsta(); return; }
    if (d.open && SOLO && d.open !== SOLO) return;        // 따로 연 방 창은 자기 방만
    clearOpenNote();
    if (d.letter) { closeLayer(); go('vLetter'); reloadRoom('main'); } else if (d.open) { closeLayer(); openRoom(d.open); }
  });
  function clearOpenNote() { try { caches.open('cherry-open').then(function (c) { return c.delete('./__open'); }).catch(function () {}); } catch (e) {} }
  function checkOpenNote() {        // 알림 눌러서 들어왔는데 메시지를 놓쳤으면 여기서 방 옮기기
    if (!ready || !window.caches || SOLO) return;
    caches.open('cherry-open').then(function (c) { return c.match('./__open').then(function (r) { if (!r) return; return r.json().then(function (d) { c.delete('./__open'); if (!d || Date.now() - (d.at || 0) > 60000) return; closeLayer(); if (d.open === 'insta') { go('vInsta'); loadInsta(); } else if (d.letter) { go('vLetter'); reloadRoom('main'); } else if (d.open) { if (d.open !== room || curTab !== 'vChat') openRoom(d.open); } }); }); }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(checkOpenNote, 300); });
  window.addEventListener('focus', function () { setTimeout(checkOpenNote, 300); });
  window.addEventListener('pageshow', function () { setTimeout(checkOpenNote, 300); });
  window.addEventListener('hashchange', function () { if (ready) { if (/^#(room-|letter)/.test(location.hash || '')) closeLayer(); routeHash(); } });        // 켜진 채로 폰 알림을 누르면 주소 끝만 바뀌고 새로 안 열림
  setInterval(function () { if (document.visibilityState === 'visible') checkOpenNote(); }, 1500);        // 켜진 채로 폰 알림을 눌렀는데 신호를 놓친 때

  // ------------------------------------------------------------ 탭
  var curTab = 'vChat', prevTab = '', swiped = false;
  // PC: 넓은 화면이면 왼쪽 목록 + 오른쪽 채팅 두 칸
  var WIDE = matchMedia('(min-width: 900px)'), leftTab = 'vRooms';
  var SOLO = (location.search.match(/[?&]room=([^&]+)/) || [])[1]; SOLO = SOLO ? decodeURIComponent(SOLO) : '';
  if (SOLO) document.documentElement.classList.add('solo');
  (function () {        // 설치한 PC 앱: 제목 줄(창 조절 버튼 줄) 높이를 재서 전체 화면 창들이 그 밑에서 시작하게
    var o = navigator.windowControlsOverlay;
    var set = function () { var h = 0; try { if (o && o.visible) h = Math.round(o.getTitlebarAreaRect().height) || 0; } catch (e) {} document.documentElement.style.setProperty('--tbh', h + 'px'); };
    set(); if (o && o.addEventListener) o.addEventListener('geometrychange', set);
  })();
  var HOMPY = /[?&]hompy=1/.test(location.search);      // PC: 미니홈피만 따로 연 창
  if (HOMPY) document.documentElement.classList.add('hompyw');
  var PC = matchMedia('(pointer:fine)').matches && !matchMedia('(pointer:coarse)').matches;
  if (PC) document.documentElement.classList.add('pc');
  // 글씨체 (이 기기에만): 앱 전체 / 현실방
  var FONTS = [['Pretendard', '프리텐다드'], ['Nanum Gothic', '나눔고딕'], ['Gowun Dodum', '고운돋움'], ['IBM Plex Sans KR', 'IBM Plex Sans'], ['Noto Serif KR', '본명조'], ['Nanum Myeongjo', '나눔명조'], ['Gowun Batang', '고운바탕'], ['Hahmlet', '함렛']];
  function fontName(f) { return (FONTS.filter(function (x) { return x[0] === f; })[0] || FONTS[0])[1]; }
  function curFont(k) { var v = ''; try { v = localStorage.getItem('cherry_font_' + k) || ''; } catch (e) {} return v || (k === 'novel' ? 'Noto Serif KR' : 'Pretendard'); }
  function loadFont(f) {
    if (!f || f === 'Pretendard' || document.querySelector('link[data-font="' + f + '"]')) return;
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.font = f;
    l.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(f).replace(/%20/g, '+') + ':wght@400;600;700&display=swap'; document.head.appendChild(l);
  }
  function applyFonts() {
    var R = document.documentElement, a = curFont('app'), n = curFont('novel');
    loadFont(a); loadFont(n);
    R.style.setProperty('--appfont', '"' + a + '"');
    R.style.setProperty('--novelfont', '"' + n + '"');
  }
  function nvGet(k) { try { return localStorage.getItem('cherry_nv_' + k) || ''; } catch (e) { return ''; } }
  function nvSet(k, v) { try { if (v) localStorage.setItem('cherry_nv_' + k, v); else localStorage.removeItem('cherry_nv_' + k); } catch (e) {} applyNv(); }
  function applyNv() {
    var R = document.documentElement.style, z = nvGet('size'), n = nvGet('narr'), d = nvGet('dial');
    if (z) R.setProperty('--nvfs', z + 'px'); else R.removeProperty('--nvfs');
    if (n) R.setProperty('--nvn', n); else R.removeProperty('--nvn');
    if (d) R.setProperty('--nvd', d); else R.removeProperty('--nvd');
    var sl = nvGet('sel'); if (sl) R.setProperty('--selc', sl + '66'); else R.removeProperty('--selc');
    var me = nvGet('me'); if (me) R.setProperty('--nvme', me); else R.removeProperty('--nvme'); document.documentElement.classList.toggle('nvme', !!me);
    var ls = nvGet('ls'), lh = nvGet('lh');
    if (ls) R.setProperty('--nvls', ls + 'em'); else R.removeProperty('--nvls');
    if (lh) R.setProperty('--nvlh', lh); else R.removeProperty('--nvlh');
    var bg = nvGet('bg'), H = document.documentElement; if (bg) R.setProperty('--nvbg', bg); else R.removeProperty('--nvbg');
    H.classList.toggle('nvbgc', !!bg);
    var dk = false; if (/^#[0-9a-f]{6}$/i.test(bg)) { var v = parseInt(bg.slice(1), 16); dk = (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) < 110; }
    H.classList.toggle('nvdark', dk);
  }
  try { applyNv(); } catch (e) {}
  // 맞춤법 검사 밑줄 끄기 (윈도우 프로그램에서 '걍' 같은 말에 줄 그음)
  document.querySelectorAll('textarea,input').forEach(function (el) { el.spellcheck = false; });
  document.addEventListener('focusin', function (e) { var t = e.target; if (t && /^(TEXTAREA|INPUT)$/.test(t.tagName) || (t && t.isContentEditable)) t.spellcheck = false; }, true);
  function setFont(k, f) { try { localStorage.setItem('cherry_font_' + k, f); } catch (e) {} applyFonts(); }
  try { applyFonts(); } catch (e) {}
  window.addEventListener('storage', function (e) { if (/^cherry_font_/.test(e.key || '')) applyFonts(); });
  // 화면 크기·글씨 크기 (이 기기에만)
  function applySize() {
    var R = document.documentElement, z = +localStorage.getItem('cherry_uiz') || 0, f = +localStorage.getItem('cherry_bfs') || 0;
    if (PC && z) R.style.setProperty('--uiz', z); else R.style.removeProperty('--uiz');
    if (f) { R.style.setProperty('--bfs', f + 'px'); R.classList.add('fs'); } else { R.style.removeProperty('--bfs'); R.classList.remove('fs'); }
  }
  try { applySize(); } catch (e) {}
  window.addEventListener('storage', function (e) { if (e.key === 'cherry_uiz' || e.key === 'cherry_bfs') applySize(); });
  function pcNarrow() { return PC && !SOLO && !wide(); }
  // 설치한 PC 앱 처음 켤 때 카톡처럼 세로로 길쭉하게
  try { if (PC && !SOLO && matchMedia('(display-mode: standalone)').matches && !localStorage.getItem('cherry_pc_sized3')) { localStorage.setItem('cherry_pc_sized3', '1'); window.resizeTo(420, Math.min(screen.availHeight - 40, 760)); } } catch (e) {}
  function wide() { return WIDE.matches && !SOLO && !HOMPY; }
  try { if (localStorage.getItem('cherry_fold') === '1') document.documentElement.classList.add('fold'); } catch (e) {}
  // 따로 연 창 위치·크기 기억
  function winOk(p) {          // 기억한 자리가 지금 화면에서 보이는 자리인지
    if (!p || !isFinite(p.x) || !isFinite(p.y) || !(p.w >= 200) || !(p.h >= 200)) return false;
    if (p.x <= -10000 || p.y <= -10000) return false;        // 윈도우: 최소화한 창은 -32000으로 나옴
    try {
      if (screen.isExtended === false) {        // 모니터 하나일 때만 화면 안인지 따짐 (여러 대면 좌표가 음수일 수도 있어서 그대로 둠)
        var L = screen.availLeft || 0, T = screen.availTop || 0, W = screen.availWidth, H = screen.availHeight;
        if (p.x + 120 > L + W || p.y + 80 > T + H || p.x + p.w < L + 120 || p.y < T - 20) return false;
      }
    } catch (e) {}
    return true;
  }
  function winFeat(key, w, h) {
    var p = null; try { p = JSON.parse(localStorage.getItem('cherry_win_' + key) || 'null'); } catch (e) {}
    if (p && !winOk(p)) p = null;        // 화면 밖으로 기억된 자리(최소화한 채 닫음 · 모니터 뺌)는 버림
    if (p && p.w) { w = p.w; h = p.h; }
    return 'popup,width=' + w + ',height=' + h + (p ? ',left=' + p.x + ',top=' + p.y : '');
  }
  if (SOLO || HOMPY) {
    var wkey = HOMPY ? 'hompy' : /[?&](call|ring)=/.test(location.search) ? 'call' : 'room:' + SOLO, wlast = '';
    var wsave = function () { if (document.visibilityState !== 'visible' || window.screenX <= -10000 || window.screenY <= -10000 || window.innerWidth < 200 || window.innerHeight < 200) return; var v = JSON.stringify({ x: window.screenX, y: window.screenY, w: window.innerWidth, h: window.innerHeight }); if (v !== wlast) { wlast = v; try { localStorage.setItem('cherry_win_' + wkey, v); } catch (e) {} } };
    setInterval(wsave, 1500); window.addEventListener('resize', wsave); window.addEventListener('beforeunload', wsave);
  }
  var popWins = {};
  function popHompy() {
    var ow = popWins.hompy; if (ow && !ow.closed) { try { ow.focus(); return; } catch (e) {} }
    var w = window.open(location.pathname + '?hompy=1', 'cherry-hompy', winFeat('hompy', 1280, 820));
    popWins.hompy = w; if (w) w.focus(); else toast('팝업이 막혔습니다');
  }
  function popRoom(r) {      // 채팅방을 따로 창으로 (이미 열려 있으면 앞으로)
    var ow = popWins[r]; if (ow && !ow.closed && !window.cherryDesktop) { try { ow.focus(); return; } catch (e) {} }
    var w = window.open(location.pathname + '?room=' + encodeURIComponent(r), 'cherry-' + r, winFeat('room:' + r, 430, 780));
    popWins[r] = w;
    if (w) w.focus(); else toast('팝업이 막혔습니다');
  }
  function applyWide() { document.documentElement.classList.toggle('wide', wide()); if (ready) go(wide() ? (curTab === 'vChat' ? leftTab : curTab) : curTab); }
  WIDE.addEventListener ? WIDE.addEventListener('change', applyWide) : WIDE.addListener(applyWide);
  document.documentElement.classList.toggle('wide', wide());
  var letterFrom = '';
  function cySplash() {        // 미니홈피 들어갈 때 잠깐 뜨는 첫 화면 (누르면 바로 넘어감)
    var V = $('#vInsta'); if (!V || V.querySelector('.cysplash')) return;
    var sp = document.createElement('div'); sp.className = 'cysplash';
    sp.innerHTML = igEra === 'now' ? '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4.5"/><circle cx="12" cy="12" r="3.6"/><circle cx="16.6" cy="7.4" r=".6" fill="currentColor"/></svg>'        // 인스타: 네모 카메라 (로고 아님)
      : '<svg viewBox="0 0 24 24"><path d="M4 11.2 12 4.5l8 6.7"/><path d="M6.5 9.5V19.5h11V9.5"/><path d="M10.2 19.5v-5h3.6v5"/></svg>';
    try { cyPaint(sp, 'me'); } catch (e) {}
    V.appendChild(sp); var off = function () { sp.classList.add('out'); setTimeout(function () { sp.remove(); }, 260); };
    sp.onclick = off; setTimeout(off, 900);
  }
  function go(tab) { setTimeout(syncBar, 60); if (tab === 'vInsta' && curTab !== 'vInsta' && !wide() && !PC) cySplash();
    if (tab === 'vInsta' && PC && !HOMPY && !SOLO && ready) { popHompy(); return; }      // PC: 미니홈피는 따로 창
    if (tab !== 'vLetter') letterFrom = '';
    var prevTab = curTab; curTab = tab; setTimeout(syncBar, 0); try { ignThemeSync(); } catch (e) {}
    if (wide() && tab !== 'vChat') leftTab = tab;
    ['vFriends', 'vRooms', 'vChat', 'vCall', 'vFace', 'vInsta', 'vLetter', 'vSet'].forEach(function (t) { $('#' + t).hidden = wide() ? !(t === 'vChat' || t === leftTab) : t !== tab; });
    document.documentElement.classList.toggle('cywide', wide() && tab === 'vInsta');      // PC: 미니홈피는 가운데 넓게
    if (wide() && tab === 'vInsta') $('#vChat').hidden = true;
    if (wide() && tab === 'vChat' && leftTab === 'vRooms') renderRooms();
    if (tab === 'vFriends') renderFriends();
    if (tab === 'vCall') { renderCalls(); loadPreviews(); }
    if (tab === 'vInsta' && prevTab !== 'vInsta') { cyS.who = 'me'; cyS.tab = 'feed'; cyS.folder = ''; cyHist.length = 0; }
    if (tab === 'vInsta') { renderInsta(); loadInsta(); igAuto(); }
    if (tab === 'vRooms' || tab === 'vFace') { renderRooms(); loadPreviews(); }
    $('#tabs').hidden = (tab === 'vChat' || tab === 'vCall') && !wide() && !pcNarrow();
    var v = $('#' + tab); v.classList.remove('enter-r', 'enter-l', 'enter-f'); void v.offsetWidth;
    if (!swiped) v.classList.add(tab === 'vChat' ? 'enter-r' : (prevTab === 'vChat' && tab === 'vRooms' ? 'enter-l' : 'enter-f'));
    prevTab = tab;
    document.querySelectorAll('#tabs button').forEach(function (b) { b.setAttribute('aria-current', wide() ? b.dataset.tab === leftTab : (b.dataset.tab === tab || (tab === 'vChat' && b.dataset.tab === 'vRooms'))); });
    if (tab === 'vRooms') { renderRooms(); loadPreviews(); }
    if (tab === 'vChat') { var l = $('#log'); l.scrollTop = l.scrollHeight; }
    if (tab === 'vSet' && !dirty) renderSettings();
  }
  (function () { var o = document.querySelector('#tabs button[data-tab=vCall]'); if (o) o.remove(); })();   // 예전 화면이 남아 있을 때
  $('#tabs').onclick = function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (curTab === 'vSet' && dirty && b.dataset.tab !== 'vSet') { toast('저장하거나 되돌려 주세요'); return; }
    if (b.dataset.tab === 'vSet' && !dirty) showSec('');
    if (curTab === 'vSet' && b.dataset.tab === 'vSet') { $('#setBody').scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (b.dataset.tab === 'vInsta' && PC && !HOMPY && !SOLO) {        // PC: 홈피는 따로 창이라 어느 쪽을 열지 고름 (열려 있는 창도 따라 바뀜)
      menu([['', '미니홈피'], ['now', 'Instagram']].map(function (o) { return { label: o[1] + (igEra === o[0] ? '  ✓' : ''), run: function () { igEra = o[0]; try { localStorage.setItem('ig_era', igEra); } catch (er) {} popHompy(); } }; }));
      return;
    }
    if (b.dataset.tab === 'vInsta') {        // 홈피 탭을 빠르게 두 번 누르면 미니홈피 ↔ 인스타
      var tn = Date.now(), dbl = tn - (b._t || 0) < 380; b._t = dbl ? 0 : tn;
      if (dbl) { haptic(); if (!(wide() ? leftTab === 'vInsta' : curTab === 'vInsta')) go('vInsta'); igSetEra(igEra === 'now' ? '' : 'now'); return; }
      if (wide() ? leftTab === 'vInsta' : curTab === 'vInsta') {        // 이미 홈피면 한 번 눌러 피드로
        if (igEra === 'now') { igN.who = ''; igN.list = ''; } else { cyHist.length = 0; cyS.who = 'me'; cyS.tab = 'feed'; cyS.folder = ''; cyKeep(); }
        var F0 = $('#igFeed'); keepN++; if (F0) { var far = F0.scrollTop > 4; delete F0.dataset.ignv; renderInsta(); if (far) { F0.scrollTop = Math.min(F0.scrollTop, 600); F0.scrollTo({ top: 0, behavior: 'smooth' }); } else F0.scrollTop = 0; var rs9 = $('#igFeed .rscroll'); if (rs9) rs9.scrollTop = 0; } else renderInsta();        // 보던 자리 붙들기를 풀고 맨 위로
        return;
      }
    }        // 홈피 탭을 한 번 더 누르면 미니홈피 ↔ 인스타
    if (b.dataset.tab !== curTab) haptic();
    go(b.dataset.tab);
  };

  // ------------------------------------------------------------ 친구
  var FR_ORDER = ['chanhee', 'yuri', 'main', 'bomin', 'wooju', 'beom'];
  function byName(ids) { return ids.slice().sort(function (a, b) { return pname(a).localeCompare(pname(b), 'ko'); }); }
  function friendIds() {        // 친구 순서: 정해 둔 애들 먼저, 나머지는 추가한 순서대로
    var all = ['main'].concat(Object.keys(people()));
    return FR_ORDER.filter(function (p) { return all.indexOf(p) >= 0; }).concat(all.filter(function (p) { return FR_ORDER.indexOf(p) < 0; }));
  }
  function pstatus(pid) { var pp = persona(pid); if (pp) return pp.status || ''; return pid === 'me' ? (cfg.user_status || '') : pid === 'main' ? (cfg.status || '') : ((people()[pid] || {}).status || ''); }

  // ------------------------------------------------------------ 인스타
  var INSTA = 'data/insta.json', insta = { posts: [] }, igBusy = false, igImg = {};
  function igAuto() {        // 예약 실행이 자주 밀려서, 인스타를 열 때도 한 번씩 깨움
    var k = 'cherry_igauto', last = 0; try { last = +localStorage.getItem(k) || 0; } catch (e) {}
    if (Date.now() - last < 40 * 60000) return;
    try { localStorage.setItem(k, String(Date.now())); } catch (e) {}
    Core.runAI('insta', { room: 'main', date: 'auto' }).then(function () { setTimeout(loadInsta, 90000); }).catch(function () {});
  }
  async function loadInsta() {
    try { insta = (await Core.readJSON(INSTA, { posts: [] })).data || { posts: [] }; insta.posts = insta.posts || []; } catch (e) { return; }
    if (curTab === 'vInsta' || wide()) renderInsta();
    igqFill();
    var pd = $('.igdet'); if (pd) igDetail(pd.dataset.id, true);
    (function () {        // 인스타 보고 DM이 왔는데 그 방이 아직 없으면 채팅 목록에 만듦
      var mk = {}; try { mk = JSON.parse(localStorage.getItem('dm_made') || '{}') || {}; } catch (e) {}
      var need = (insta.dmrooms || []).filter(function (d) { return d && d.id && d.pid && (!mk[d.id] || mk[d.id] < d.at) && !(cfg.rooms || []).some(function (g) { return g.id === d.id; }); });
      (insta.dmrooms || []).forEach(function (d) { if (d && d.id) mk[d.id] = d.at; }); try { localStorage.setItem('dm_made', JSON.stringify(mk)); } catch (e) {}
      if (need.length) saveRooms(function (rs) { need.forEach(function (d) { if (rs.some(function (g) { return g.id === d.id; })) return; var g0 = { id: d.id, name: pname(d.pid), members: [d.pid], era: 'now' }; if (d.persona && (cfg.personas || {})[d.persona]) g0.persona = d.persona; rs.push(g0); }); });
    })();
    loadExt(); loadCy();
  }
  function igDate(at) { var d = new Date(at), n = new Date(); return (d.getFullYear() !== n.getFullYear() ? d.getFullYear() + '년 ' : '') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function igLikeN(x) {        // 내 친구들 하트 + 모르는 사람들 하트(시간 지나며 늘어남)
    var n = x.likeN || 0; if (n) { var h = Math.max(0, (Date.now() - Date.parse(x.at)) / 36e5); n = Math.round(n * Math.min(1, 0.12 + 0.88 * Math.sqrt(h / 24))); }
    return (x.likes || []).length + n;
  }
  function igNum(n) { return n >= 10000 ? (Math.round(n / 1000) / 10 + '').replace(/\.0$/, '') + '만' : n.toLocaleString(); }
  function igLive(x) { return !x.story || Date.now() - Date.parse(x.at) < 864e5; }
  function igRecent(at) { var m = Math.round((Date.now() - Date.parse(at)) / 6e4); return m >= 0 && m < 1440 ? (m < 1 ? '방금 전' : m < 60 ? m + '분 전' : Math.floor(m / 60) + '시간 전') : ''; }        // 하루 안 된 글만
  function igAgo(at) {
    var m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 6e4));
    return m < 1 ? '방금' : m < 60 ? m + '분' : m < 1440 ? Math.floor(m / 60) + '시간' : m < 10080 ? Math.floor(m / 1440) + '일' : dayLabel(dayOf(at)).replace(/^\d+년 /, '');
  }
  var HOMPY_DEF = {        // 홈피 기본 정보 (관리에서 고치면 그게 우선)
    me: { sex: 'f', birth: '1984.07.06' }, main: { sex: 'm', birth: '1981.12.25', id: 'seodragon' }, chanhee: { sex: 'm', birth: '1981.07.07' },
    bomin: { sex: 'm', birth: '1980.09.01' }, wooju: { sex: 'm', birth: '1983.05.05' }, yuri: { sex: 'm', birth: '1985.01.02' }, beom: { sex: 'm', birth: '1985.08.22' }
  };
  function igCfg(pid) {
    if (String(pid).indexOf('x:') === 0) { var h = (typeof cyx !== 'undefined' && cyx.homes && cyx.homes[pid]) || {}, o = {}; ['theme', 'skin', 'point', 'cover'].forEach(function (k) { if (h[k]) o[k] = h[k]; }); return o; }      // 친구 앱 홈피: 친구가 정한 스킨 · 색
    return Object.assign({}, HOMPY_DEF[pid] || {}, (cfg.ig || {})[pid] || {});
  }
  function ignPs() { return Object.keys(cfg.personas || {}).filter(function (k) { return !(cfg.personas[k] || {}).removed; }); }
  function ignCfg(pid) {        // 인스타(현재) 프로필: 미니홈피랑 따로. 'me@키'는 그 페르소나의 인스타 프로필
    var m = /^me@(.+)$/.exec(String(pid)); return (cfg.ign || {})[m ? 'me:' + m[1] : pid] || {};
  }
  var IGN_FOL = { main: [1380, 38], bomin: [2640, 96], beom: [846, 512], chanhee: [402, 388], wooju: [263, 141], yuri: [97, 64] };        // 팔로워 · 팔로잉 기본값 (프로필 편집에서 바꿀 수 있음)
  function ignFol(pid) { var c = ignCfg(pid), d = IGN_FOL[pid] || (ignIsMe(pid) ? ignMeFol(pid) : [150, 150]); return [c.fol != null && c.fol !== '' ? +c.fol : d[0], c.fing != null && c.fing !== '' ? +c.fing : d[1]]; }
  function ignMeFol(pid) {        // 내 계정 기본값: 첫 프로필은 284 · 301, 다른 프로필은 프로필마다 다른 숫자
    var m = /^me@(.+)$/.exec(String(pid)), k = m ? m[1] : '';
    if (!k || ignPs().indexOf(k) <= 0) return [284, 301];
    var h = 7; for (var i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) % 100003;
    return [58 + h % 340, 72 + (h * 7) % 290];
  }
  function ignBase(pid) { var m = /^me@(.+)$/.exec(String(pid)); return m ? 'me:' + m[1] : pid; }        // 이름 · 프사 기본값은 그 페르소나 것
  function ignIsMe(pid) { return /^me(@|$)/.test(String(pid)); }
  function ignDp(x) { return x.by === 'me' && x.acct && ignPs().indexOf(x.acct) >= 0 ? 'me@' + x.acct : x.by; }      // 글에 보일 계정
  function ignCur() { var k = cfg.ign_cur; return k && ignPs().indexOf(k) >= 0 ? 'me@' + k : 'me'; }
  function igName(pid) { if (String(pid).indexOf('mob:') === 0) return String(pid).slice(4); if (igEra === 'now' && ignCfg(pid).name) return ignCfg(pid).name; pid = ignBase(pid); return igCfg(pid).name || (pid === 'me' ? pname(roomMe('main')) : pname(pid)); }
  function igWho(pid) { if (String(pid).indexOf('x:') === 0) return extName[pid] || '친구'; if (igEra === 'now' && String(pid).indexOf('mob:') !== 0) return ignCfg(pid).id || ignCfg(pid).name || igCfg(ignBase(pid)).id || igName(ignBase(pid)); return igCfg(pid).id || igName(pid); }
  function igEdit(who) {
    var c = igCfg(who), w = document.createElement('div'); w.className = 'igpe';
    w.innerHTML = '<div class="igpet"><button type="button" class="ic" data-x aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><b>프로필 편집</b><button type="button" class="igpeok" data-ok>완료</button></div>'
      + '<div class="igpeav"><div class="av" data-pid="' + esc(igAvPid(who)) + '"></div></div>'
      + '<label class="igpef"><span>이름</span><input id="igeName" maxlength="30"></label><label class="igpef"><span>사용자 이름</span><input id="igeId" maxlength="30" autocapitalize="off" autocorrect="off" spellcheck="false"></label>';
    document.body.appendChild(w); igFill(w);
    $('#igeName', w).value = c.name || ''; $('#igeName', w).placeholder = pid0n(who); $('#igeId', w).value = c.id || '';
    $('[data-x]', w).onclick = function () { w.remove(); };


    $('[data-ok]', w).onclick = async function () {
      var nm = $('#igeName', w).value.trim(), id = $('#igeId', w).value.trim().replace(/^@/, '').replace(/\s+/g, '_');
      try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.ig = d.ig || {}; var v = d.ig[who] = d.ig[who] || {}; if (nm) v.name = nm; else delete v.name; if (id) v.id = id; else delete v.id; if (!Object.keys(v).length) delete d.ig[who]; return d; }, '홈피 프로필'); } catch (e) { fail(e); return; }
      w.remove(); renderInsta(); if ($('.igpf')) igProfile(who); toast('저장했습니다');
    };
  }
  function ignEdit(who) {        // 인스타 프로필 편집: 이름 · 사용자 이름 · 소개 · 프사 (미니홈피 프로필은 그대로)
    var c = ignCfg(who), file = null, w = document.createElement('div'); w.className = 'igpe';
    w.innerHTML = '<div class="igpet"><button type="button" class="ic" data-x aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><b>프로필 편집</b><button type="button" class="igpeok" data-ok>완료</button></div>'
      + '<div class="igpeav"><button type="button" class="ignavb" aria-label="프사 바꾸기"><div class="av" data-pid="' + esc(igAvPid(who)) + '"></div></button>' + (c.photo ? '<button type="button" class="ignavx">기본 프사로</button>' : '') + '</div>'
      + '<label class="igpef"><span>이름</span><input id="igeName" maxlength="30"></label><label class="igpef"><span>사용자 이름</span><input id="igeId" maxlength="30" autocapitalize="off" autocorrect="off" spellcheck="false"></label>'
      + '<label class="igpef"><span>소개</span><textarea id="igeBio" maxlength="150" rows="3"></textarea></label>'
      + '<label class="igpef"><span>팔로워</span><input id="igeFol" inputmode="numeric" maxlength="9"></label><label class="igpef"><span>팔로잉</span><input id="igeFing" inputmode="numeric" maxlength="9"></label>';
    document.body.appendChild(w); igFill(w);
    $('#igeName', w).value = c.name || ''; $('#igeName', w).placeholder = pid0n(ignBase(who)); $('#igeId', w).value = c.id || ''; $('#igeId', w).placeholder = igCfg(ignBase(who)).id || ''; $('#igeBio', w).value = c.bio || ''; $('#igeFol', w).value = c.fol != null ? c.fol : ''; $('#igeFol', w).placeholder = ignFol(who)[0]; $('#igeFing', w).value = c.fing != null ? c.fing : ''; $('#igeFing', w).placeholder = ignFol(who)[1];
    $('[data-x]', w).onclick = function () { w.remove(); };
    var drop = false, inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = function () { file = inp.files[0] || null; if (!file) return; drop = false; var av = $('.ignavb .av', w); av.innerHTML = ''; var im = new Image(); im.src = URL.createObjectURL(file); im.alt = ''; av.appendChild(im); };
    $('.ignavb', w).onclick = function () { inp.click(); };
    if ($('.ignavx', w)) $('.ignavx', w).onclick = function () { drop = true; file = null; var av = $('.ignavb .av', w); av.innerHTML = ''; avatarHTML(av, ignBase(who)); this.remove(); };
    $('[data-ok]', w).onclick = async function () {
      var b = this; if (b.disabled) return; b.disabled = true;
      var nm = $('#igeName', w).value.trim(), id = $('#igeId', w).value.trim().replace(/^@/, '').replace(/\s+/g, '_'), bio = $('#igeBio', w).value.trim(), ph = '', fo = $('#igeFol', w).value.replace(/[^0-9]/g, ''), fi = $('#igeFing', w).value.replace(/[^0-9]/g, '');
      try {
        if (file) { var up = await Core.uploadImage(file, 'insta'); ph = up.path; igImg[up.path] = up.url; }
        cfg = await Core.modifyJSON(CFG, {}, function (d) { d.ign = d.ign || {}; var wk = ignBase(who), v = d.ign[wk] = d.ign[wk] || {}; if (nm) v.name = nm; else delete v.name; if (id) v.id = id; else delete v.id; if (bio) v.bio = bio; else delete v.bio; if (fo) v.fol = +fo; else delete v.fol; if (fi) v.fing = +fi; else delete v.fing; if (ph) v.photo = ph; else if (drop) delete v.photo; if (!Object.keys(v).length) delete d.ign[wk]; return d; }, '인스타 프로필');
      } catch (e) { b.disabled = false; fail(e); return; }
      w.remove(); renderInsta(); toast('저장했습니다');
    };
  }
  function pid0n(who) { return who === 'me' ? pname(roomMe('main')) : pname(who); }
  function igAvPid(pid) { return pid === 'me' ? 'me' : pid; }
  // ── 친구랑 같이 쓰는 인스타 (Supabase) ──
  var SB = { url: 'https://yhvigzldqvtvrodzzlut.supabase.co', key: 'sb_publishable_EP9sLwdQilOYFyFy5hAs1Q_ssqNMW3z', app: 'cherrytalk' };
  var ext = { posts: [], likes: {}, cmts: {}, at: 0 }, extAv = {}, extName = {};
  function sbSpace() { return String(cfg.ig_space || '').trim(); }
  async function sb(path, opt) {
    opt = opt || {}; var h = { apikey: SB.key, 'x-space': sbSpace(), 'x-app': SB.app, 'Content-Type': 'application/json' };
    if (opt.prefer) h.Prefer = opt.prefer;
    var r = await fetch(SB.url + '/rest/v1/' + path, { method: opt.method || 'GET', headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined });
    if (!r.ok) { var em = ''; try { em = (await r.json()).message || ''; } catch (e) {} var er = new Error('공유 미니홈피 ' + r.status); er.detail = em; er.status = r.status; throw er; }
    return r.status === 204 ? null : r.json().catch(function () { return null; });
  }
  async function sbUpload(name, blob) {
    // 덮어쓰기(x-upsert)는 저장소 select · update 권한까지 필요해서 막힘 → 새 파일로만 올리고, 같은 이름이 이미 있으면 그걸 씀
    var r = await fetch(SB.url + '/storage/v1/object/ig/' + encodeURIComponent(sbSpace()) + '/' + name, { method: 'POST', headers: { apikey: SB.key, 'Content-Type': blob.type || 'image/jpeg' }, body: blob });
    if (!r.ok) { var tx = ''; try { tx = await r.text(); } catch (e) {} if (!/duplicate|already exists/i.test(tx)) { console.warn('사진 공유 실패', r.status, tx.slice(0, 160)); throw new Error('사진 공유 ' + r.status); } }
    return SB.url + '/storage/v1/object/public/ig/' + encodeURIComponent(sbSpace()) + '/' + name;
  }
  function sbTag(t) { var h = 0; t = String(t); for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h.toString(36); }        // 파일 이름에 붙일 짧은 표시 (그림이 바뀌면 이름도 바뀜)
  async function blobOf(path) { var u = await Core.imageURL(path); var r = await fetch(u); return r.blob(); }
  async function sbAvatar(pid) {
    var ph = pphoto(pid); if (!ph) return '';
    var ck = 'sbav:' + sbSpace() + ':' + ph; try { var c0 = sessionStorage.getItem(ck); if (c0) return c0; } catch (e) {}
    try { var u = await sbUpload('av_' + String(pid).replace(/[^a-z0-9_-]/gi, '_') + '_' + sbTag(ph) + '.jpg', await blobOf(ph)); try { sessionStorage.setItem(ck, u); } catch (e) {} return u; } catch (e) { console.warn('프사 공유 실패', e); return ''; }
  }
  function sbWho(pid) { return SB.app + ':' + pid; }
  var SB_NOTITLE = false;
  async function igShare(id, quiet) {
    if (!sbSpace()) { if (!quiet) toast('설정에서 공유 암호를 먼저 넣어 주세요'); return; }
    var x = igFind(id); if (!x || x.sbId) return;
    if (!quiet) toast('공유하는 중입니다');
    try {
      var img = x.img ? await sbUpload(x.id + '_' + sbTag(x.img) + '.jpg', await blobOf(x.img)) : '';
      var row = { id: SB.app + '_' + x.id, space: sbSpace(), app: SB.app, author: sbWho(x.by), author_name: igWho(x.by), avatar_url: await sbAvatar(x.by), at: x.at, caption: x.caption || '', descr: x.desc || '', img_url: img, story: !!x.story };
      if (x.title && !SB_NOTITLE) row.title = x.title;
      try { await sb('ig_posts', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates' }); }
      catch (e1) { if (!row.title || !/ 400$/.test(String(e1 && e1.message || e1))) throw e1; SB_NOTITLE = true; delete row.title; await sb('ig_posts', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates' }); }      // title 칸이 아직 없으면 빼고
      igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === id; })[0]; if (y) { y.sbId = row.id; if (img) y.sbImg = x.img; } });
      if (!quiet) toast('친구랑 공유했습니다');
    } catch (e) { if (!quiet) fail(e); else console.warn(e); }
  }
  async function cyAvFix() {        // 프사 주소가 비어 있는 우리 쪽 홈피: 프사를 다시 올려서 친구한테도 보이게 (한 번)
    var ps = ['me'].concat(friendIds().filter(function (p) { return !(people()[p] || {}).removed && !cyOff(p); }));
    for (var i = 0; i < ps.length; i++) { try { if (!(cyx.homes[ps[i]] || {}).avatar_url && pphoto(ps[i])) await cyPutHome(ps[i], {}); } catch (e) { console.warn(e); } }
  }
  var cyShareBusy = false;
  async function cyAutoShare() {        // 친구 앱 사람이랑 일촌인 캐릭터의 새 글은 알아서 공유 (친구 피드에도 뜨게)
    if (cyShareBusy || !cyOn() || !cyx.friends) return; cyShareBusy = true;
    try {
      var linked = {}; cyx.friends.forEach(function (f) { if (f.status !== 'ok') return; if (f.from_app === SB.app && f.to_app !== SB.app) linked[cyPid(f.from_home)] = 1; if (f.to_app === SB.app && f.from_app !== SB.app) linked[cyPid(f.to_home)] = 1; });
      var cut = new Date(Date.now() - 3 * 864e5).toISOString();
      var todo = insta.posts.filter(function (x) { return !x.story && x.era !== 'now' && !x.sbId && !x.noShare && linked[x.by] && x.at > cut; }).slice(-3);        // 친구 앱 사람이랑 일촌인 홈피(나 포함) 글만
      for (var i = 0; i < todo.length; i++) await igShare(todo[i].id, true);
      // 공유한 뒤에 그림이 그려졌거나 다시 그려진 글: 친구 쪽에도 그림을 올려 줌 (친구 앱이 따로 안 그려도 되게)
      var late = insta.posts.filter(function (x) { return x.sbId && !x.ext && x.img && x.sbImg !== x.img && x.at > cut; }).slice(-3);
      for (var j = 0; j < late.length; j++) {
        try {
          var y0 = late[j], u = await sbUpload(y0.id + '_' + sbTag(y0.img) + '.jpg', await blobOf(y0.img));
          var got = await sb('ig_posts?id=eq.' + encodeURIComponent(y0.sbId), { method: 'PATCH', body: { img_url: u + '?v=' + Date.now() }, prefer: 'return=representation' });
          if (!got || !got.length) { console.warn('공유 글 그림 갱신이 안 됨 (ig_posts 수정 권한)'); continue; }
          await igSave((function (pid, im) { return function (d) { var y = d.posts.filter(function (z) { return z.id === pid; })[0]; if (y) y.sbImg = im; }; })(y0.id, y0.img));
        } catch (e) { console.warn(e); }
      }
    } finally { cyShareBusy = false; }
  }
  async function igUnshare(id) {
    var x = igFind(id); if (!x || !x.sbId) return;
    try { await sb('ig_posts?id=eq.' + encodeURIComponent(x.sbId), { method: 'DELETE' }); } catch (e) { fail(e); return; }
    igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === id; })[0]; if (y) { delete y.sbId; y.noShare = true; } });
  }
  async function loadExt() {
    if (!sbSpace()) { ext.posts = []; return; }
    try {
      var since = new Date(Date.now() - 14 * 864e5).toISOString();
      var posts = await sb('ig_posts?select=*&at=gte.' + since + '&order=at.desc&limit=80');
      var ids = posts.map(function (p) { return p.id; }); var mine = insta.posts.filter(function (x) { return x.sbId; }).map(function (x) { return x.sbId; });
      var all = ids.concat(mine).filter(function (v, i, a) { return a.indexOf(v) === i; });
      var likes = all.length ? await sb('ig_likes?select=*&post_id=in.(' + all.map(encodeURIComponent).join(',') + ')') : [];
      var cmts = all.length ? await sb('ig_comments?select=*&post_id=in.(' + all.map(encodeURIComponent).join(',') + ')&order=at.asc') : [];
      ext.likes = {}; ext.cmts = {};
      likes.forEach(function (l) { (ext.likes[l.post_id] = ext.likes[l.post_id] || []).push(l); extName['x:' + l.who] = l.who_name; });
      cmts.forEach(function (c) { (ext.cmts[c.post_id] = ext.cmts[c.post_id] || []).push(c); extName['x:' + c.who] = c.who_name; if (c.avatar_url) extAv['x:' + c.who] = c.avatar_url; });
      ext.posts = posts.filter(function (p) { return p.app !== SB.app; }).map(function (p) {
        extName['x:' + p.author] = p.author_name; if (p.avatar_url) extAv['x:' + p.author] = p.avatar_url;
        return { id: 'x:' + p.id, sbId: p.id, ext: true, by: 'x:' + p.author, at: p.at, caption: p.caption, title: p.title || '', desc: p.descr, imgUrl: p.img_url, story: p.story };
      });
      ext.at = Date.now();
      if (curTab === 'vInsta' || wide()) renderInsta();
    } catch (e) { console.warn(e); }
  }
  function extView(x) {        // 공유된 게시물에 친구 쪽 좋아요·댓글 얹어서 보여 주기
    if (!x.sbId) return x;
    var mine = function (who) { return who.indexOf(SB.app + ':') === 0; };
    var lk = (ext.likes[x.sbId] || []).filter(function (l) { return !mine(l.who); }).map(function (l) { return 'x:' + l.who; });
    var cm = (ext.cmts[x.sbId] || []).filter(function (c) { return !mine(c.who); }).map(function (c) { return { id: 'x:' + c.id, by: 'x:' + c.who, text: c.text, at: c.at, to: c.to_id ? (c.to_id.indexOf(SB.app + '_') === 0 ? c.to_id.slice(SB.app.length + 1) : 'x:' + c.to_id) : undefined, ext: true }; });
    if (x.ext) {
      var my = (ext.likes[x.sbId] || []).filter(function (l) { return mine(l.who); }).map(function (l) { return l.who.slice(SB.app.length + 1); });
      var mc = (ext.cmts[x.sbId] || []).filter(function (c) { return mine(c.who); }).map(function (c) { return { id: c.id.slice(SB.app.length + 1), by: c.who.slice(SB.app.length + 1), text: c.text, at: c.at, to: c.to_id ? 'x:' + c.to_id : undefined }; });
      return Object.assign({}, x, { likes: lk.concat(my), comments: cm.concat(mc).sort(function (a, b) { return tms(a.at) - tms(b.at); }) });
    }
    return Object.assign({}, x, { likes: (x.likes || []).concat(lk), comments: (x.comments || []).concat(cm).sort(function (a, b) { return tms(a.at) - tms(b.at); }) });
  }
  async function sbLike(sbId, pid, on) {
    if (on) await sb('ig_likes', { method: 'POST', body: { post_id: sbId, space: sbSpace(), who: sbWho(pid), who_name: igWho(pid) }, prefer: 'resolution=ignore-duplicates' });
    else await sb('ig_likes?post_id=eq.' + encodeURIComponent(sbId) + '&who=eq.' + encodeURIComponent(sbWho(pid)), { method: 'DELETE' });
  }
  async function sbComment(sbId, c) {
    if (extAv['av:' + c.by] == null) extAv['av:' + c.by] = await sbAvatar(c.by);
    await sb('ig_comments', { method: 'POST', body: { id: SB.app + '_' + c.id, space: sbSpace(), post_id: sbId, who: sbWho(c.by), who_name: igWho(c.by), avatar_url: extAv['av:' + c.by] || '', text: c.text, to_id: c.to ? (String(c.to).indexOf('x:') === 0 ? String(c.to).slice(2) : SB.app + '_' + c.to) : null } });
  }

  var igEra = ''; try { igEra = localStorage.getItem('ig_era') === 'now' ? 'now' : ''; } catch (e) {}      // '' 미니홈피(2004) · 'now' 인스타(현재)
  var igN = { who: '', list: '' };        // 인스타: 보고 있는 프로필, 글 목록으로 펼친 글
  function eraOK(x) { return igEra === 'now' ? (x.era === 'now' || !!x.story) : x.era !== 'now'; }
  function igSetEra(e) { igEra = e === 'now' ? 'now' : ''; try { localStorage.setItem('ig_era', igEra); } catch (er) {} igN.who = ''; igN.list = ''; if (!wide() && !PC) cySplash(); renderInsta(); var F = $('#igFeed'); if (F) F.scrollTop = 0; syncBar && setTimeout(syncBar, 0); }
  addEventListener('storage', function (e) {        // 다른 창에서 미니홈피 ↔ 인스타를 바꾸면 이 창도 따라감
    if (e.key !== 'ig_era') return; var v = e.newValue === 'now' ? 'now' : ''; if (v === igEra) return;
    if (HOMPY) igSetEra(v); else igEra = v;
  });
  var keepN = 0;
  function keepScroll(L, st, hh) {        // 목록을 다시 그린 뒤에도 보던 자리 유지. 그림이 아직 안 떠서 내용이 짧아진 동안은 밑에 빈 칸을 받쳐 둠
    if (!(st > 4)) return;
    var my = ++keepN, sp = document.createElement('div'), moved = false, stop = function () { moved = true; };
    sp.className = 'kpsp'; sp.style.cssText = 'height:0;flex:none;pointer-events:none'; L.appendChild(sp);
    L.addEventListener('touchstart', stop, { passive: true, once: true }); L.addEventListener('wheel', stop, { passive: true, once: true });
    var fit = function (last) {
      if (my !== keepN || !sp.isConnected) return;
      var need = hh - (L.scrollHeight - sp.offsetHeight); sp.style.height = (last || need <= 0 ? 0 : need) + 'px';
      if (!moved && Math.abs(L.scrollTop - st) > 2) L.scrollTop = st;
      if (last) { L.removeEventListener('touchstart', stop); L.removeEventListener('wheel', stop); sp.remove(); if (!moved && Math.abs(L.scrollTop - st) > 2) L.scrollTop = st; }
    };
    fit(); requestAnimationFrame(function () { fit(); });
    [80, 200, 450, 900, 1600, 2600].forEach(function (ms) { setTimeout(function () { fit(); }, ms); }); setTimeout(function () { fit(true); }, 4000);
  }
  function igNowRender(L) {        // 인스타(현재): 스토리 줄 · 피드 · 프로필 격자
    document.documentElement.classList.remove('cyskinon'); L.style.background = '';
    var all = insta.posts.filter(function (x) { return x.era === 'now' && !x.story; }).sort(function (a, b) { return tms(b.at) - tms(a.at); });
    var ppl = ['me'].concat(friendIds().filter(function (p) { return !(people()[p] || {}).removed; })), h = '';        // 미니홈피에서 숨긴 사람도 인스타엔 나옴
    if (igN.who) {
      var mine = all.filter(function (x) { return ignDp(x) === igN.who; }), isMe = ignIsMe(igN.who);
      var accts = isMe && ignPs().length ? ['me'].concat(ignPs().map(function (k) { return 'me@' + k; })) : [];
      h = '<div class="ign">';        // 뒤로는 위 왼쪽 버튼 · 왼쪽 끝에서 밀기
      if (igN.list) h += mine.map(function (x) { return igPostHTML(x); }).join('');
      else h += '<div class="igpf"><div class="igpfh"><div class="av" data-pid="' + esc(igAvPid(igN.who)) + '"' + (insta.posts.some(function (x) { return x.story && x.by === igN.who && igLive(x); }) ? ' data-igstory="' + esc(igN.who) + '"' : '') + '></div><div class="igpfn"><div><b>' + mine.length + '</b><span>게시물</span></div><div><b>' + igNum(ignFol(igN.who)[0]) + '</b><span>팔로워</span></div><div><b>' + igNum(ignFol(igN.who)[1]) + '</b><span>팔로잉</span></div></div></div><div class="ignnm">' + esc(igName(igN.who)) + '</div>' + (ignCfg(igN.who).bio ? '<p class="ignbio">' + esc(ignCfg(igN.who).bio) + '</p>' : '') + '<div class="ignbtns"><button type="button" class="ignedit" data-ignedit="' + esc(igN.who) + '">프로필 편집</button>' + (!isMe ? '<button type="button" class="ignedit" data-igaskpost="' + esc(igN.who) + '">새 글 받기</button>' : '<button type="button" class="ignedit" data-ignth>테마</button>') + (igArch(igN.who).length ? '<button type="button" class="ignedit" data-ignarch="' + esc(igN.who) + '">지난 스토리</button>' : '') + '</div>' + (accts.length ? '<div class="ignac">' + accts.map(function (a) { return '<button type="button" data-ignacct="' + esc(a) + '"' + (a === igN.who ? ' class="on"' : '') + '><div class="av" data-pid="' + esc(a) + '"></div><span>' + esc(igWho(a)) + '</span></button>'; }).join('') + '</div>' : '') + '</div>'
        + (mine.length ? '<div class="igpfg igng">' + mine.map(function (x) { return '<button type="button" data-ignopen="' + esc(x.id) + '">' + (x.img ? '<div class="igph" data-igimg="' + esc(x.img) + '"></div>' : '<div class="igph igdesc"><span>' + esc(x.desc || x.caption || '') + '</span></div>') + '</button>'; }).join('') + '</div>' : '<div class="ignempty"><i><svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.2-2h5l1.2 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.3"/></svg></i><b>아직 게시물이 없습니다</b></div>');
      h += '</div>';
    } else {
      var live = function (p) { return insta.posts.some(function (x) { return x.story && x.by === p && igLive(x); }); };
      h = '<div class="ign"><div class="igst">' + ppl.filter(function (p) { return p === 'me' || live(p); }).map(function (p) { return '<button type="button" class="igsti" data-igstory="' + esc(p) + '"><div class="av' + (live(p) ? ' ring' : '') + '" data-pid="' + esc(igAvPid(p === 'me' ? ignCur() : p)) + '"></div>' + (p === 'me' && !live(p) ? '<i>+</i>' : '') + '<span>' + esc(p === 'me' ? '내 스토리' : igWho(p)) + '</span></button>'; }).join('') + '</div>'
        + (all.length ? all.slice(0, 60).map(function (x) { return igPostHTML(x); }).join('') : '<div class="ignempty"><i><svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.2-2h5l1.2 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.3"/></svg></i><b>아직 게시물이 없습니다</b></div>') + '</div>';
    }
    var vk = igN.who + '|' + igN.list, same = L.dataset.ignv === vk, st = L.scrollTop, hh = L.scrollHeight;
    L.innerHTML = h; igFill(L); L.dataset.ignv = vk;
    if (same) keepScroll(L, st, hh);        // 하트 · 댓글로 다시 그려도 보던 자리 그대로
    else if (igN.list) { var el = L.querySelector('[data-igp="' + igN.list + '"]'); if (el) el.scrollIntoView(); }
    else L.scrollTop = 0;
  }
  var ignTh = ''; try { ignTh = localStorage.getItem('ign_theme') || ''; } catch (e) {}        // 인스타 테마: '' 앱 테마 · light · dark
  var ignPt = ''; try { ignPt = localStorage.getItem('ign_point') || ''; } catch (e) {}        // 인스타 포인트 색: '' 테마 기본 · #hex
  var IGN_TH = [['', '앱 테마'], ['light', '밝게'], ['cream', '크림'], ['gray', '회색'], ['dim', '짙은 남색'], ['dark', '어둡게']];
  var IGN_PT = [['', '기본'], ['#2f6fed', '파랑'], ['#1f8a5b', '초록'], ['#7a4fd6', '보라'], ['#e0702a', '주황'], ['#c8352b', '빨강'], ['#2b3a67', '남색'], ['#6b5a4a', '갈색']];
  function ignThemeSync() {
    var on = igEra === 'now' && (curTab === 'vInsta' || (wide() && leftTab === 'vInsta')), H = document.documentElement;
    IGN_TH.forEach(function (o) { if (o[0]) H.classList.toggle('ignth-' + o[0], on && ignTh === o[0]); });
    ['--acc', '--tab', '--mine', '--mineInk'].forEach(function (k) { if (on && ignPt) H.style.setProperty(k, k === '--mineInk' ? '#fff' : ignPt, 'important'); else if (H.dataset.ignpt) H.style.removeProperty(k); });
    if (on && ignPt) H.dataset.ignpt = '1'; else delete H.dataset.ignpt;
    setTimeout(syncBar, 0);
  }
  function ignThemePick() {
    var ptName = (IGN_PT.filter(function (o) { return o[0] === ignPt; })[0] || ['', '기본'])[1];
    menu(IGN_TH.map(function (o) { return { label: o[1] + (ignTh === o[0] ? '  ✓' : ''), run: function () { ignTh = o[0]; try { localStorage.setItem('ign_theme', ignTh); } catch (e) {} ignThemeSync(); } }; })
      .concat([{ label: '포인트 색 · ' + ptName, run: function () { setTimeout(function () {
        menu(IGN_PT.map(function (o) { return { label: o[1] + (ignPt === o[0] ? '  ✓' : ''), run: function () { ignPt = o[0]; try { localStorage.setItem('ign_point', ignPt); } catch (e) {} ignThemeSync(); } }; }));
      }, 60); } }]));
  }
  function igRedo(id) {        // 캐릭터 글 내용 다시 받기
    var x = igFind(id); if (!x) return; if (igAsking['r' + id]) { toast('글을 다시 쓰는 중입니다'); return; }
    igAsking['r' + id] = 1; toast(igName(x.by) + ' 님이 글을 다시 쓰는 중입니다'); var old = insta.updated_at;
    Core.runAI('insta', { room: 'main', date: 'redo:' + id }).then(function (r) {
      if (r !== 'success') { igAsking['r' + id] = 0; toast('글을 못 받았습니다'); return; }
      return Core.reloadUntilChanged(INSTA, { posts: [] }, old).catch(function () {}).then(function () { igAsking['r' + id] = 0; return loadInsta(); });
    }).catch(function (e) { igAsking['r' + id] = 0; fail(e); });
  }
  var igAsking = {};
  function igAskPost(pid) {        // 버튼 눌러서 그 캐릭터가 지금 글 하나 올리게
    if (igAsking[pid]) { toast('글을 쓰는 중입니다'); return; }
    igAsking[pid] = 1; haptic(); toast(igName(pid) + ' 님이 글을 쓰는 중입니다');
    var old = insta.updated_at;
    Core.runAI('insta', { room: 'main', date: 'post:' + pid + (igEra === 'now' ? '@now' : '') }).then(function (r) {
      if (r !== 'success') { igAsking[pid] = 0; toast('글을 못 받았습니다'); return; }
      return Core.reloadUntilChanged(INSTA, { posts: [] }, old).catch(function () {}).then(function () { igAsking[pid] = 0; return loadInsta(); });
    }).catch(function (e) { igAsking[pid] = 0; fail(e); });
  }
  document.addEventListener('click', function (e) { var b = e.target.closest('[data-igaskpost]'); if (!b) return; e.stopPropagation(); igAskPost(b.dataset.igaskpost); }, true);
  function igPhoto(x) {
    if (x.imgUrl) return '<div class="igph"><img alt="" src="' + esc(x.imgUrl) + '"></div>';
    if (x.img) return '<div class="igph" data-igimg="' + esc(x.img) + '"></div>';
    return '<div class="igph igdesc"><svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.2-2h5l1.2 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.3"/></svg><span>' + esc(x.desc || '') + '</span></div>';
  }
  function igCanDM(x) { return x && !x.ext && x.by !== 'me' && String(x.by).indexOf('mob:') !== 0 && String(x.by).indexOf('x:') !== 0; }
  async function igDM(x, text) {        // 스토리 · 게시물을 인용해서 그 사람 채팅방(지금 시대)으로 보냄
    text = (text || '').trim(); if (!text || !igCanDM(x)) return;
    if ((cfg.friend_hide || {})[x.by]) { toast('숨긴 친구입니다'); return; }
    var pid = x.by, nid = pid + '-now', meK = ignCur() === 'me' ? roomMe('main') : 'me:' + ignCur().slice(3);        // 인스타 기본 계정은 기본 방(main)에서 쓰는 프로필과 같은 사람
    var cands = (cfg.rooms || []).filter(function (g) { return (g.members || []).length === 1 && g.members[0] === pid && !g.face && !g.self && roomMe(g.id) === meK; });        // 그 프로필로 그 사람과 쓰던 방이 있으면 거기로
    var old0 = pid === 'main' ? 'main' : pid, pick = cands.filter(function (g) { return g.era === 'now'; })[0] || (meK !== 'me' ? cands[0] || (roomMe(old0) === meK ? { id: old0 } : null) : null);
    if (pick) nid = pick.id;
    else if ((cfg.rooms || []).some(function (g) { return g.id === nid; }) && roomMe(nid) !== meK) nid = (pid + '-now-' + (meK === 'me' ? 'me' : meK.slice(3))).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);        // 그 방은 다른 프로필이 쓰는 중: 이 프로필 방을 따로
    if (!pick && !(cfg.rooms || []).some(function (g) { return g.id === nid; })) await saveRooms(function (rs) { if (rs.some(function (g) { return g.id === nid; })) return; var g0 = { id: nid, name: pname(pid), members: [pid], era: 'now' }; if (meK !== 'me') g0.persona = meK.slice(3); rs.push(g0); });        // 새 방은 지금 쓰는 인스타 프로필로
    await openRoom(nid);
    var ex = { text: text.slice(0, 1000), ig: x.id, igDesc: (x.desc || '').slice(0, 160) }; ex[x.story ? 'igStory' : 'igPost'] = (x.caption || x.title || x.desc || '').slice(0, 60);
    send(ex);
  }
  function igqFill() {        // 인용한 스토리 · 게시물 썸네일: 그림이 있으면 채움 (인스타를 아직 안 읽었으면 읽고 나서 다시)
    document.querySelectorAll('.igqt[data-igqt]').forEach(function (el) {
      if (el.querySelector('img')) return;
      var x = igFind(el.dataset.igqt); if (!x) return;
      var put = function (u) { if (!u || el.querySelector('img')) return; var i = new Image(); i.alt = ''; i.src = u; el.textContent = ''; el.appendChild(i); };
      if (x.imgUrl) put(x.imgUrl);
      else if (x.img) (igImg[x.img] ? Promise.resolve(igImg[x.img]) : Core.imageURL(x.img).then(function (u) { igImg[x.img] = u; return u; })).then(put).catch(function () {});
    });
  }
  function igQuote(m) {        // 스토리 · 게시물 보고 온 DM: 인스타처럼 어디에 답한 건지 위에 붙임 (그 반응의 첫 말풍선에만)
    if ((m.igStory == null && m.igPost == null) || (m.from !== 'me' && m !== store.chat.filter(function (y) { return y.ig === m.ig && y.from !== 'me'; })[0])) return '';
    var st = m.igStory != null, x = insta.posts.filter(function (y) { return y.id === m.ig; })[0], tx = (st ? m.igStory : m.igPost) || '';
    setTimeout(igqFill, 0);
    return '<div class="quote igq" data-igq="' + esc(m.ig) + '">' + '<i class="igqt" data-igqt="' + esc(m.ig) + '"><svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.2-2h5l1.2 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.3"/></svg></i>' + '<div><b>' + (st ? '스토리에 답장했습니다' : '게시물에 답장했습니다') + '</b>' + (tx ? '<span>' + esc(tx) + '</span>' : '') + '</div></div>';
  }
  function igFill(root) {
    root.querySelectorAll('[data-igimg]').forEach(function (el) {
      var k = el.dataset.igimg; if (el.firstChild) return;
      (igImg[k] ? Promise.resolve(igImg[k]) : Core.imageURL(k).then(function (u) { igImg[k] = u; return u; })).then(function (u) { if (u && !el.firstChild) { var i = new Image(); i.src = u; i.alt = ''; el.appendChild(i); } }).catch(function () {});
    });
    root.querySelectorAll('.av[data-pid]').forEach(function (el) {
      if (el.firstChild) return; var p = el.dataset.pid;
      var nph = igEra === 'now' && el.closest('#vInsta,.igpe,.igsl,.igsn,.igsv') ? ignCfg(p).photo : '';
      p = ignBase(p);
      if (nph) { (igImg[nph] ? Promise.resolve(igImg[nph]) : Core.imageURL(nph).then(function (u) { igImg[nph] = u; return u; })).then(function (u) { if (u && !el.firstChild) { var i3 = new Image(); i3.src = u; i3.alt = ''; el.appendChild(i3); } }).catch(function () { avatarHTML(el, p); }); return; }
      if (p.indexOf('x:') === 0) { if (extAv[p]) { var i2 = new Image(); i2.src = extAv[p]; i2.alt = ''; el.appendChild(i2); } else el.textContent = (extName[p] || '?').slice(0, 1); return; }
      avatarHTML(el, p);
    });
  }
  function igLikes(x) {
    var n = (x.likes || []).length; if (!n) return '';
    return '<div class="iglk">' + esc(igWho(x.likes[0])) + (n > 1 ? ' 외 ' + (n - 1) + '명' : '') + '이 좋아합니다</div>';
  }
  function igPostHTML(x, full) {
    var cs = cyThread(x.comments), me = (x.likes || []).indexOf('me') >= 0, dp = igEra === 'now' ? ignDp(x) : x.by;
    var show = cs.slice(-2);
    return '<article class="igp" data-igp="' + esc(x.id) + '"><div class="igh"><div class="av" data-pid="' + esc(igAvPid(dp)) + '" data-igprof="' + esc(dp) + '"></div><b data-igprof="' + esc(dp) + '">' + esc(igWho(dp)) + '</b><span></span>' + (!x.ext ? '<button type="button" class="ic igdel" data-igdel="' + esc(x.id) + '" aria-label="삭제"><svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg></button>' : '') + '</div>'
      + igPhoto(x)
      + '<div class="igact"><button type="button" class="ic' + (me ? ' on' : '') + '" data-iglike="' + esc(x.id) + '" aria-label="좋아요"><svg viewBox="0 0 24 24"><path d="M12 20.3l-7.4-7.2a4.7 4.7 0 0 1 0-6.7 4.7 4.7 0 0 1 6.6 0l.8.8.8-.8a4.7 4.7 0 0 1 6.6 0 4.7 4.7 0 0 1 0 6.7z"/></svg>' + (igLikeN(x) ? '<em>' + igNum(igLikeN(x)) + '</em>' : '') + '</button><button type="button" class="ic" data-igcmt="' + esc(x.id) + '" aria-label="댓글"><svg viewBox="0 0 24 24"><path d="M20.5 11.6a8.4 8.4 0 0 1-12.2 7.5L3.6 20.4l1.3-4.5a8.4 8.4 0 1 1 15.6-4.3z"/></svg>' + (cs.length ? '<em>' + cs.length + '</em>' : '') + '</button>' + (igEra === 'now' && igCanDM(x) ? '<button type="button" class="ic" data-igdm="' + esc(x.id) + '" aria-label="메시지"><svg viewBox="0 0 24 24"><path d="M21 3.5L10.5 14M21 3.5l-6.6 17-3.9-6.5L4 10.1z"/></svg></button>' : '') + '</div>'
      + (x.caption ? '<div class="igcap' + (full ? '' : ' cut') + '"><b>' + esc(igWho(dp)) + '</b> ' + esc(x.caption) + '</div>' : '')
      + (cs.length > 2 ? '<button type="button" class="igmore" data-igcmt="' + esc(x.id) + '">댓글 ' + cs.length + '개 모두 보기</button>' : '')
      + '<div class="igcs">' + show.map(function (c) { return '<div class="igc' + (c.to ? ' rep' : '') + '"><b>' + esc(igWho(c.by)) + '</b> ' + esc(c.text) + (full ? '<div class="igcm"><span>' + igAgo(c.at) + '</span><button type="button" data-igrep="' + esc(c.id) + '">답글</button>' + '<button type="button" data-igcdel="' + esc(c.id) + '">삭제</button>' + '</div>' : '') + '</div>'; }).join('') + '</div><div class="igdt">' + (igRecent(x.at) || igDate(x.at)) + '</div></article>';
  }
  // 인스타 알림: 내 게시물 하트·댓글, 내 댓글에 단 답글
  function igActs() {
    var out = [], mineC = {};
    var all0 = insta.posts.concat(ext.posts).map(extView);
    all0.forEach(function (x) { (x.comments || []).forEach(function (c) { if (c.by === 'me') mineC[c.id] = 1; }); });
    all0.forEach(function (x) {
      if (x.by === 'me') {
        (x.likes || []).forEach(function (b) { if (b !== 'me') out.push({ id: 'l:' + x.id + ':' + b, by: b, at: (x.likeAt || {})[b] || x.at, post: x, kind: 'like' }); });
        (x.comments || []).forEach(function (c) { if (c.by !== 'me' && !(c.to && mineC[c.to])) out.push({ id: 'c:' + c.id, by: c.by, at: c.at, post: x, kind: 'cmt', text: c.text }); });
      }
      (x.comments || []).forEach(function (c) { if (c.by !== 'me' && c.to && mineC[c.to]) out.push({ id: 'c:' + c.id, by: c.by, at: c.at, post: x, kind: 'rep', text: c.text }); });
    });
    cyAllGuest().forEach(function (g) {
      if (g.host === 'me' && g.by !== 'me') out.push({ id: 'g:' + g.id, by: g.by, at: g.at, kind: 'guest', text: g.text, host: 'me' });
      if (g.by === 'me' && g.reply && g.reply.text) out.push({ id: 'gr:' + g.id, by: g.host, at: g.reply.at, kind: 'greply', text: g.reply.text, host: g.host });
    });
    var meH = cyHid('me');        // 내 홈피 일만 (캐릭터 홈피 일촌은 캐릭터 몫)
    (cyx.friends || []).forEach(function (f) {
      if (f.to_home !== meH && f.from_home !== meH) return;
      if (f.status === 'wait' && f.to_app === SB.app && f.from_app !== SB.app) out.push({ id: 'f:' + f.id, by: 'x:' + f.from_home, at: f.at, kind: 'fr', text: f.msg || '', host: 'me' });
      else if (f.status === 'ok' && f.to_app === SB.app && f.from_app !== SB.app) out.push({ id: 'fo:' + f.id, by: 'x:' + f.from_home, at: f.at, kind: 'frok', text: cyNm(cyPid(f.to_home)), host: 'me' });      // 친구 쪽에서 신청해서 일촌이 됨
      else if (f.status === 'ok' && f.from_app === SB.app && f.to_app !== SB.app) out.push({ id: 'fo:' + f.id, by: 'x:' + f.to_home, at: f.at, kind: 'frok', text: cyNm(cyPid(f.from_home)), host: 'me' });      // 우리가 보낸 신청을 받아 줌
    });
    cyAllIl().forEach(function (i) { if (i.host === 'me' && i.by !== 'me') out.push({ id: 'i:' + i.id + i.at, by: i.by, at: i.at, kind: 'ilchon', text: i.text, host: 'me' }); });
    var nowE = igEra === 'now';        // 인스타 알림과 미니홈피 알림은 따로
    out = out.filter(function (a) { return a.post ? (a.post.era === 'now' || !!a.post.story) === nowE : !nowE; });
    return out.sort(function (a, b) { return tms(b.at) - tms(a.at); }).slice(0, 80);
  }
  var igSeen = {}; try { igSeen = JSON.parse(localStorage.getItem('cherry_igseen') || '{}') || {}; } catch (e) {}
  setInterval(function () { if (document.visibilityState !== 'visible') return; Promise.all([curTab === 'vInsta' ? loadInsta() : null, cyOn() ? loadCy() : null]).then(igActDot).catch(function () {}); }, 120000);      // 2분마다 일촌신청 · 방명록 새로 확인
  function igActDot() { var b = $('#igAct'); if (!b) return; var n = igActs().some(function (a) { return !igSeen[a.id]; }); b.classList.toggle('new', n); }
  $('#igAct') && ($('#igAct').onclick = function igActOpen(again) {
    var list = igActs(), box = again === true && layer.querySelector('.igactbox') ? layer.querySelector('.igactbox') : full('알림'); box.classList.add('igactbox');
    if (again !== true) {        // 위에서 당기면 새로고침
      Array.prototype.forEach.call(box.parentNode.querySelectorAll(':scope > .igptr'), function (x) { x.remove(); });
      pullRefresh(box, function () { return Promise.all([loadInsta(), loadCy()]).catch(function () {}).then(function () { if (layer.querySelector('.igactbox')) igActOpen(true); }); });
    }
    if (again !== true) Promise.all([loadInsta(), loadCy()]).catch(function () {}).then(function () { if (layer.querySelector('.igactbox')) igActOpen(true); });      // 열 때마다 새로 받아서 다시 그림
    var W = { like: igEra === 'now' ? '님이 좋아합니다' : '님이 사진에 공감했습니다', cmt: '님이 댓글을 남겼습니다: ', rep: '님이 답글을 남겼습니다: ', guest: '님이 방명록을 남겼습니다: ', greply: '님이 방명록에 답글을 달았습니다: ', ilchon: '님이 일촌평을 남겼습니다: ', fr: '님이 일촌신청을 보냈습니다', frok: '님과 일촌이 됐습니다: ' };
    box.innerHTML = '<div class="igal">' + (list.length ? list.map(function (a) {
      var pic = a.post ? (a.post.img ? '<div class="igph" data-igimg="' + esc(a.post.img) + '"></div>' : '<div class="igph igdesc"></div>') : '';
      return '<button type="button" class="igar' + (igSeen[a.id] ? '' : ' new') + '"' + (a.post ? ' data-igaid="' + esc(a.post.id) + '"' : ' data-cyah="' + esc(a.host) + '" data-cyak="' + a.kind + '"') + '><div class="av" data-pid="' + esc(igAvPid(a.by)) + '"></div><p><b>' + esc(cyNm(a.by)) + '</b>' + W[a.kind] + (a.text ? esc(a.text) : '') + ' <span>' + igAgo(a.at) + '</span></p>' + pic + (a.kind === 'fr' && a.id.indexOf('f:') === 0 ? '<span class="igfrok" data-cyfrok="' + esc(a.id.slice(2)) + '">받기</span>' : '') + '</button>';
    }).join('') : '<div class="igshe">아직 알림이 없습니다</div>') + '</div>';
    igFill(box);
    list.forEach(function (a) { igSeen[a.id] = 1; }); var ks = Object.keys(igSeen); if (ks.length > 600) ks.slice(0, ks.length - 600).forEach(function (k) { delete igSeen[k]; });
    try { localStorage.setItem('cherry_igseen', JSON.stringify(igSeen)); } catch (e) {} igActDot();
    box.onclick = function (e) { var r = e.target.closest('[data-igaid]'); if (r) { igDetail(r.dataset.igaid); return; } var h = e.target.closest('[data-cyah]'); if (h) { if (h.dataset.cyak === 'fr' || h.dataset.cyak === 'frok') { cyFrPage(); return; } closeLayer(); cyGo(h.dataset.cyah, h.dataset.cyak === 'ilchon' ? 'home' : 'guest'); } };
  });
  // ── 미니홈피 (싸이월드 틀: 홈 · 사진첩 · 방명록 · 일촌평 · 오늘의 기분 · TODAY) ──
  //    방명록 · 일촌평 · 기분 · 홈 정보는 공유 암호가 있으면 Supabase(친구 앱과 같이), 없으면 체리톡 저장소
  var cyS = { who: 'me', tab: 'feed', folder: '' };      // 열 때마다 내 홈피 새 글부터
  var MOODS = ['기쁨', '행복', '설렘', '신남', '평범', '심심', '멍', '피곤', '졸림', '귀찮음', '바쁨', '배고픔', '외로움', '우울', '슬픔', '짜증', '화남', '사랑'];
  var cyTo = {}, cyx = { guest: [], ilchon: [], homes: {}, friends: null, at: 0 }, cySynced = false;
  function cyKeep() { try { localStorage.setItem('cherry_cy', JSON.stringify({ who: cyS.who, tab: cyS.tab, folder: cyS.folder })); } catch (e) {} }
  function cyThread(list) {        // 답글은 답한 댓글 바로 밑에
    list = (list || []).slice(); var by = {}, kids = {}, top = [], out = [];
    list.forEach(function (c) { by[c.id] = c; });
    function root(c) { var n = 0; while (c.to && by[c.to] && n++ < 20) c = by[c.to]; return c.id; }
    list.forEach(function (c) { if (c.to && by[c.to]) (kids[root(c)] = kids[root(c)] || []).push(c); else top.push(c); });
    top.forEach(function (c) { out.push(c); (kids[c.id] || []).forEach(function (k) { out.push(k); }); });
    return out;
  }
  function cyOn() { return !!sbSpace(); }
  function cyHid(pid) { return String(pid).indexOf('x:') === 0 ? String(pid).slice(2) : SB.app + ':' + pid; }
  function cyPid(h) { h = String(h || ''); return h.indexOf(SB.app + ':') === 0 ? h.slice(SB.app.length + 1) : 'x:' + h; }
  function cyApp(h) { return String(h).split(':')[0]; }
  function cyHash(s) { var h = 7; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  function cyNm(who) { return String(who).indexOf('x:') === 0 ? (extName[who] || ((cyx.homes[who] || {}).name) || '친구') : igName(who); }
  function cyHome(who) { return cyx.homes[who] || {}; }
  function cyInfo(who) {        // 이름 옆 성별·생일, 일촌명, 소개, 제목
    if (String(who).indexOf('x:') === 0) { var h = cyHome(who); return { sex: h.sex || '', birth: h.birth || '', nick: h.nick || '', intro: h.intro || '', title: h.title || '' }; }
    var c = igCfg(who); return { sex: c.sex || '', birth: c.birth || '', nick: c.nick || '', intro: c.intro != null && c.intro !== '' ? c.intro : (who === 'me' ? (cfg.user_status || '') : pstatus(who)), title: c.title || '' };
  }
  // 글에 [2004.03.25] 같은 날짜를 적으면 그 날짜로 보이고 글에선 지움. 2004 모드면 연도만 2004로
  var CYD = /\[\s*(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})\s*\]/;
  function cyStrip(t) { return String(t || '').replace(CYD, '').replace(/^[ \t]+|[ \t]+$/g, '').replace(/^\n+|\n+$/g, ''); }
  function cyWhen(at, text) {
    var m = String(text || '').match(CYD), d = new Date(at);
    if (m) d = new Date(+m[1], +m[2] - 1, +m[3], d.getHours(), d.getMinutes());
    else if (cfg.cy_year !== 'now') d = new Date(2004, d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
    return d;
  }
  function cyDate(at, text) { var d = cyWhen(at, text); return d.getFullYear() + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' + ('0' + d.getDate()).slice(-2); }
  function cyDT(at, text) { var d = cyWhen(at, text); return cyDate(at, text) + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function cyKey(at, text) { return cyWhen(at, text).getTime(); }
  function cyPosts(who) { return insta.posts.concat(ext.posts).filter(function (x) { return x.by === who && !x.story && x.era !== 'now'; }).map(extView).sort(function (a, b) { return cyKey(b.at, b.caption) - cyKey(a.at, a.caption); }); }
  function cyTitle(x) { var t = x.title || cyStrip(x.caption).split('\n')[0] || x.desc || '사진'; return t.length > 30 ? t.slice(0, 30) + '…' : t; }
  function cyFrOK(xp) {        // 친구 앱 사람: 일촌 맺었으면 true
    if (String(xp).indexOf('x:') !== 0) return true;
    if (!cyx.friends) return true;
    var h = String(xp).slice(2);
    return cyx.friends.some(function (f) { return f.status === 'ok' && ((f.from_app === SB.app && f.to_home === h) || (f.to_app === SB.app && f.from_home === h)); });
  }
  function cyOff(p) { return !!((cfg.ig || {})[p] || {}).off; }        // 미니홈피에서 숨긴 사람 (대화는 그대로)
  function cyPeople() {
    var out = ['me'].concat(friendIds().filter(function (p) { return !(people()[p] || {}).removed && !cyOff(p); }));
    Object.keys(cyx.homes).forEach(function (p) { if (p.indexOf('x:') === 0 && out.indexOf(p) < 0 && cyFrOK(p)) out.push(p); });
    ext.posts.forEach(function (x) { if (out.indexOf(x.by) < 0 && cyFrOK(x.by)) out.push(x.by); });
    return out;
  }
  function cyRel(h) {        // 내 홈피와 그 홈피 사이: ok · out(보냄) · in(받음) · ''
    var me = cyHid('me'), f = (cyx.friends || []).filter(function (f) { return (f.from_home === me && f.to_home === h) || (f.to_home === me && f.from_home === h); })[0];
    return !f ? '' : f.status === 'ok' ? 'ok' : f.from_home === me ? 'out' : 'in:' + f.id;
  }
  function cyFrBtn(h) {
    if (!cyOn()) return '';
    var r = cyRel(h);
    if (r === 'ok') return '<span class="cyadm cyfrok">일촌</span>';
    if (r === 'out') return '<span class="cyadm cyfrok">신청함</span>';
    if (r.indexOf('in:') === 0) return '<button type="button" class="cyadm cyfrb" data-cyfrok="' + esc(r.slice(3)) + '">일촌 받기</button>';
    return '<button type="button" class="cyadm cyfrb" data-cyfrask="' + esc(h) + '">일촌신청</button>';
  }
  async function cyAccept(fid) {
    var nk2 = await editLine('일촌명', ''); if (nk2 == null) return false;
    await sb('ig_friends?id=eq.' + encodeURIComponent(fid), { method: 'PATCH', body: { status: 'ok', to_nick: nk2.trim().slice(0, 12), to_name: cyNm('me') } });
    toast('일촌이 됐습니다'); await loadCy(); return true;
  }
  async function cyAsk(h) {
    var nk = await editLine((cyx.homes['x:' + h] || {}).name ? cyx.homes['x:' + h].name + ' 님 일촌명' : '일촌명', ''); if (nk == null) return false;
    await sb('ig_friends', { method: 'POST', body: { id: SB.app + '_' + uid('f'), space: sbSpace(), from_home: cyHid('me'), from_app: SB.app, from_name: cyNm('me'), from_nick: nk.trim().slice(0, 12), to_home: h, to_app: cyApp(h), to_name: (cyx.homes['x:' + h] || {}).name || '', status: 'wait', at: stamp() } });
    toast('일촌신청을 보냈습니다'); await loadCy(); return true;
  }
  document.addEventListener('click', async function (e) {        // 홈피 위 일촌신청 · 일촌 받기
    var b = e.target.closest('[data-cyfrask],[data-cyfrok]'); if (!b) return; e.stopPropagation();
    try { var ok = b.dataset.cyfrask ? await cyAsk(b.dataset.cyfrask) : await cyAccept(b.dataset.cyfrok); if (ok) b.outerHTML = '<span class="cyadm cyfrok">' + (b.dataset.cyfrask ? '신청함' : '일촌') + '</span>'; } catch (er) { fail(er); }
  }, true);
  function cyFrPage() {        // 일촌 관리: 받은 신청 · 보낸 신청 · 일촌 · 신청할 수 있는 홈피
    if (!cyOn()) { toast('설정에서 친구 홈피 공유 암호를 먼저 넣어 주세요'); return; }
    if (!cyFrPage.synced) { cyFrPage.synced = true; var na = SB_NOADDR; cyPutHome('me', {}).then(function () { if (SB_NOADDR !== na && $('.fradd')) cyFrPage(); }).catch(function (e) { console.warn(e); }); }      // 내 홈피 주소를 한 번 더 올려 둠
    var hvw = String(cyS.who).indexOf('x:') === 0 ? 'me' : cyS.who, hv = cyHid(hvw);        // 지금 보고 있는 우리 쪽 홈피(내 홈피 · 캐릭터 홈피)의 일촌만
    var box = midFull(hvw === 'me' ? '일촌 관리' : cyNm(hvw) + ' 일촌'), F = (cyx.friends || []).filter(function (f) { return f.from_home === hv || f.to_home === hv; }), me = cyHid('me'); cyPaint(box.parentNode);
    var other = function (f) { return f.from_home === hv ? { h: f.to_home, n: f.to_name, k: f.to_nick } : { h: f.from_home, n: f.from_name, k: f.from_nick }; };
    var inq = F.filter(function (f) { return f.status === 'wait' && f.to_app === SB.app; }), outq = F.filter(function (f) { return f.status === 'wait' && f.from_app === SB.app; }), ok = F.filter(function (f) { return f.status === 'ok' && (f.from_app === SB.app || f.to_app === SB.app); });
    var rel = {}; F.forEach(function (f) { if (f.from_app === SB.app || f.to_app === SB.app) rel[other(f).h] = 1; });
    var cand = hvw !== 'me' ? [] : Object.keys(cyx.homes).filter(function (p) { return p.indexOf('x:') === 0 && !rel[p.slice(2)]; });
    (function () {        // 친구 앱 주소가 바뀌어서 같은 홈피가 옛 주소로 여러 개 남은 것: 제일 최근에 올라온 것만
      var best = {};
      cand.forEach(function (p) { var h = cyx.homes[p], k = (h.name || '') + '|' + (p.split(':')[2] || ''), t = String(h.updated_at || h.mood_at || ''); if (!best[k] || t > best[k].t) best[k] = { p: p, t: t }; });
      cand = cand.filter(function (p) { var h = cyx.homes[p]; return best[(h.name || '') + '|' + (p.split(':')[2] || '')].p === p; });
    })();
    var row = function (av, nm, sub, btns) { return '<div class="frr">' + av + '<div class="frn"><b>' + esc(nm) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>' + btns + '</div>'; };
    var avx = function (h) { return '<div class="av" data-pid="x:' + esc(h) + '"></div>'; };
    var cyMoved = function (f) {      // 친구 홈피 아이디가 바뀌어서 옛 주소로 간 신청: 같은 이름 · 같은 칸(me, bomin…)의 새 주소
      if (cyx.homes['x:' + f.to_home]) return '';
      var tail = f.to_home.split(':')[1];
      return (Object.keys(cyx.homes).filter(function (p) { return p.indexOf('x:') === 0 && p.split(':')[2] === tail && cyApp(p.slice(2)) !== SB.app && !rel[p.slice(2)] && (!f.to_name || cyx.homes[p].name === f.to_name); })[0] || '').slice(2);
    };
    var offs = friendIds().filter(function (p) { return !(people()[p] || {}).removed && cyOff(p); });
    box.innerHTML = '<div class="frp"><form class="fradd"><input placeholder="홈피 주소" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40"><button type="submit" class="pri">일촌신청</button></form>'
      + (cyx.friends ? '' : '<div class="cye">Supabase에 일촌 표가 아직 없습니다</div>')
      + (SB_NOADDR ? '<div class="cye">홈피 주소가 친구한테 안 보입니다. Supabase에서 hompy-all.sql을 실행해 주세요</div>' : '')
      + (inq.length ? '<h4>받은 신청</h4>' + inq.map(function (f) { return row(avx(f.from_home), f.from_name || '친구', (f.from_nick ? '일촌명 ' + f.from_nick : '') + (f.msg ? ' · ' + f.msg : ''), '<button type="button" class="pri" data-frok="' + esc(f.id) + '">수락</button><button type="button" data-frdel="' + esc(f.id) + '">거절</button>'); }).join('') : '')
      + (outq.length ? '<h4>보낸 신청</h4>' + outq.map(function (f) { var nh = cyMoved(f); return row(avx(f.to_home), f.to_name || '친구', (nh ? '주소가 바뀜 · ' + nh : '기다리는 중 · ' + f.to_home), (nh ? '<button type="button" class="pri" data-frre="' + esc(f.id + '|' + nh) + '">다시 보내기</button>' : '') + '<button type="button" data-frdel="' + esc(f.id) + '">취소</button>'); }).join('') : '')
      + '<h4>일촌</h4>' + (ok.length ? ok.map(function (f) { var o = other(f); return row(avx(o.h), o.n || '친구', o.k ? '일촌명 ' + o.k : '', '<button type="button" data-frgo="x:' + esc(o.h) + '">홈피</button><button type="button" data-frdel="' + esc(f.id) + '">끊기</button>'); }).join('') : '<div class="cye">아직 일촌이 없습니다</div>')
      + (cand.length ? '<h4>같은 공간의 홈피</h4>' + cand.map(function (p) { var h = cyx.homes[p]; return row(avx(p.slice(2)), h.name || '친구', (h.addr ? '@' + h.addr : p.slice(2)) + (h.title ? ' · ' + h.title : ''), '<button type="button" data-frgo="' + esc(p) + '">홈피</button><button type="button" class="pri" data-frreq="' + esc(p.slice(2)) + '">일촌신청</button>'); }).join('') : '')
      + (offs.length ? '<h4>숨긴 홈피</h4>' + offs.map(function (p) { return row('<div class="av" data-pid="' + esc(igAvPid(p)) + '"></div>', cyNm(p), '', '<button type="button" data-fron="' + esc(p) + '">다시 보이기</button>'); }).join('') : '')
      + '</div>';
    igFill(box); if (hvw !== 'me') $('.fradd', box).style.display = 'none';        // 신청은 내 홈피에서만
    $('.fradd', box).onsubmit = async function (e) {        // 주소로 일촌신청
      e.preventDefault();
      var v = $('input', this).value.trim().replace(/^@/, '').toLowerCase(); if (!v) return;
      var hit = Object.keys(cyx.homes).filter(function (p) { if (p.indexOf('x:') !== 0) return false; var h = cyx.homes[p], id = p.slice(2).toLowerCase(); return (h.addr || '').toLowerCase() === v || id === v || id.split(':')[1] === v || (h.name || '').toLowerCase() === v; })[0];      // 주소 · 아이디 · 이름 아무거나
      if (!hit) { var nx = Object.keys(cyx.homes).filter(function (p) { return p.indexOf('x:') === 0; }).length; toast(nx ? '그 주소의 홈피를 못 찾았습니다 (같은 공간 친구 홈피 ' + nx + '개)' : '같은 공간에 친구 홈피가 하나도 없습니다. 공유 암호가 같은지 확인해 주세요'); return; }
      if (rel[hit.slice(2)]) { toast('이미 일촌이거나 신청한 홈피입니다'); return; }
      try { await cyFrReq(hit.slice(2)); } catch (er) { fail(er); return; }
      await loadCy(); cyFrPage();
    };
    async function cyFrReq(h) {
      var nk = await editLine((cyx.homes['x:' + h] || {}).name ? cyx.homes['x:' + h].name + ' 님 일촌명' : '일촌명', ''); if (nk == null) return;
      await sb('ig_friends', { method: 'POST', body: { id: SB.app + '_' + uid('f'), space: sbSpace(), from_home: me, from_app: SB.app, from_name: cyNm('me'), from_nick: nk.trim().slice(0, 12), to_home: h, to_app: cyApp(h), to_name: (cyx.homes['x:' + h] || {}).name || '', status: 'wait', at: stamp() } });
      toast('일촌신청을 보냈습니다');
    }
    box.onclick = async function (e) {
      var b = e.target.closest('button'); if (!b || b.type === 'submit') return;
      try {
        if (b.dataset.frreq) {
          await cyFrReq(b.dataset.frreq);
        } else if (b.dataset.frre) {
          var pr = b.dataset.frre.split('|'), of = F.filter(function (x) { return x.id === pr[0]; })[0] || {};
          await sb('ig_friends', { method: 'POST', body: { id: SB.app + '_' + uid('f'), space: sbSpace(), from_home: me, from_app: SB.app, from_name: cyNm('me'), from_nick: of.from_nick || '', to_home: pr[1], to_app: cyApp(pr[1]), to_name: (cyx.homes['x:' + pr[1]] || {}).name || '', status: 'wait', at: stamp() } });
          await sb('ig_friends?id=eq.' + encodeURIComponent(pr[0]), { method: 'DELETE' });
          toast('새 주소로 다시 보냈습니다');
        } else if (b.dataset.frok) {
          var nk2 = await editLine('일촌명', ''); if (nk2 == null) return;
          await sb('ig_friends?id=eq.' + encodeURIComponent(b.dataset.frok), { method: 'PATCH', body: { status: 'ok', to_nick: nk2.trim().slice(0, 12), to_name: cyNm('me') } });
          toast('일촌이 됐습니다');
        } else if (b.dataset.frdel) {
          if (!(await ask('정말 하시겠습니까?', '', '확인', true))) return;
          await sb('ig_friends?id=eq.' + encodeURIComponent(b.dataset.frdel), { method: 'DELETE' });
        } else if (b.dataset.frgo) { closeLayer(); cyGo(b.dataset.frgo, 'home'); return; }
        else if (b.dataset.fron) { var pp = b.dataset.fron; cfg = await Core.modifyJSON(CFG, {}, function (d) { if (d.ig && d.ig[pp]) delete d.ig[pp].off; return d; }, '홈피 보이기'); toast('다시 보입니다'); }
      } catch (er) { fail(er); return; }
      await loadCy(); cyFrPage();
    };
  }
  function cyFeed() { return insta.posts.concat(ext.posts).filter(function (x) { return !x.story && x.era !== 'now' && !cyOff(x.by) && cyFrOK(x.by); }).map(extView).sort(function (a, b) { return tms(b.at) - tms(a.at); }).slice(0, 40); }
  function cyAllGuest() { return cyOn() ? cyx.guest : (insta.guest || []); }
  function cyAllIl() { return cyOn() ? cyx.ilchon : (insta.ilchon || []); }
  function cyGuest(host) { return cyAllGuest().filter(function (g) { return g.host === host; }).sort(function (a, b) { return cyKey(b.at, b.text) - cyKey(a.at, a.text); }); }
  function cyIlchon(host) { return cyAllIl().filter(function (i) { return i.host === host; }).sort(function (a, b) { return cyKey(b.at, b.text) - cyKey(a.at, a.text); }); }
  function cyMood(who) { return (cyOn() ? cyHome(who).mood : ((insta.mood || {})[who] || {}).m) || '평범'; }
  function cyToday(who) {
    var d = ymd(new Date()), ps = cyPosts(who), t = cyHash(who + d) % 9 + (who === 'me' ? 1 : 3);
    if (who === 'me') t += cyAllGuest().concat(cyAllIl()).filter(function (g) { return g.host === 'me' && g.by !== 'me' && dayOf(g.at) === d; }).length
      + ps.reduce(function (n, x) { return n + (x.comments || []).filter(function (c) { return c.by !== 'me' && dayOf(c.at) === d; }).length; }, 0);
    else { var top = ps.reduce(function (m, x) { return Math.max(m, x.likeN || 0); }, 0); t += Math.round(Math.sqrt(top) / 2); }
    var first = ps.length ? ps[ps.length - 1].at : null, days = first ? Math.max(1, Math.round((Date.now() - Date.parse(first)) / 864e5)) : 1;
    var per = who === 'me' ? 5 : 7 + cyHash(who) % 9;
    return { t: t, total: days * per + cyHash(who) % 400 + t };
  }
  // ── Supabase: 방명록 · 일촌평 · 홈 정보 ──
  function cyGRow(r) { return { id: r.id, host: cyPid(r.host), by: cyPid(r.author), text: r.body || '', at: r.at, secret: !!r.secret, hidden: !!r.secret && !r.body, reply: r.reply ? { text: r.reply, at: r.reply_at || r.at } : null, answered: r.reply != null }; }
  async function loadCy() {
    if (!cyOn()) return;
    try {
      var rs = await Promise.all([sb('ig_guest_list?select=*&order=at.desc&limit=500'), sb('ig_ilchon?select=*&order=at.desc&limit=400'), sb('ig_homes?select=*')]);
      try { cyx.friends = await sb('ig_friends?select=*&order=at.desc'); } catch (e) { cyx.friends = null; }      // 표가 없으면(옛날 방식) 다 보이게
      if (cyx.friends) {        // 친구가 우리 캐릭터한테 보낸 일촌신청은 캐릭터가 알아서 받음 (나한테 온 건 내가 직접)
        var auto = cyx.friends.filter(function (f) { return f.status === 'wait' && f.to_app === SB.app && f.to_home !== cyHid('me'); });
        for (var ai = 0; ai < auto.length; ai++) {
          try { var tp = cyPid(auto[ai].to_home); await sb('ig_friends?id=eq.' + encodeURIComponent(auto[ai].id), { method: 'PATCH', body: { status: 'ok', to_name: cyNm(tp), to_nick: '' } }); auto[ai].status = 'ok'; } catch (e) { console.warn(e); }
        }
      }
      cyx.homes = {}; (rs[2] || []).forEach(function (h) { var p = cyPid(h.id); cyx.homes[p] = h; if (p.indexOf('x:') === 0) { if (h.name) extName[p] = h.name; if (h.avatar_url) extAv[p] = h.avatar_url; } });
      cyx.guest = (rs[0] || []).map(function (r) { var g = cyGRow(r); if (g.by.indexOf('x:') === 0) { if (r.author_name) extName[g.by] = extName[g.by] || r.author_name; if (r.avatar_url) extAv[g.by] = extAv[g.by] || r.avatar_url; } return g; });
      cyx.ilchon = (rs[1] || []).map(function (r) { var p = cyPid(r.author); if (p.indexOf('x:') === 0 && r.author_name) extName[p] = extName[p] || r.author_name; return { id: r.id, host: cyPid(r.host), by: p, text: r.body || '', nick: r.nick || '', at: r.at }; });
      cyx.at = Date.now();
      if (curTab === 'vInsta' || wide()) renderInsta();
      if (!cySynced) { cySynced = true; cyMigrate(); cySyncHomes(); }
      setTimeout(cyAutoShare, 1500);
      if (!cyAvFix.done) { cyAvFix.done = true; setTimeout(cyAvFix, 4000); }
    } catch (e) { console.warn(e); }
  }
  async function cyHomeRow(pid) {
    var i = cyInfo(pid), ph = pphoto(pid), k = 'cherry_cyav_' + pid, av = '';
    try { var c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && c.ph === ph) av = c.url; } catch (e) {}
    if (ph && !av) { av = await sbAvatar(pid); try { localStorage.setItem(k, JSON.stringify({ ph: ph, url: av })); } catch (e) {} }
    return { id: cyHid(pid), space: sbSpace(), app: SB.app, name: cyNm(pid), title: i.title || '', intro: i.intro || '', sex: i.sex || '', birth: i.birth || '', nick: i.nick || '', avatar_url: av, addr: (igCfg(pid).id || (pid === 'me' ? '' : pid)).toLowerCase(), theme: cyTheme(pid) === 'app' ? '' : cyTheme(pid), skin: igCfg(pid).skin || '', point: igCfg(pid).point || '', cover: igCfg(pid).cover || '' };
  }
  var SB_NOADDR = false;
  var SB_NOCOL = {};
  async function cyUpsertHome(row) {        // 표에 아직 없는 칸만 빼고 다시 (주소는 되도록 살림)
    row = Object.assign({}, row); Object.keys(SB_NOCOL).forEach(function (k) { delete row[k]; });
    for (var tries = 0; tries < 8; tries++) {
      try { await sb('ig_homes?on_conflict=id', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates' }); return; }
      catch (e) {
        if (e.status !== 400) throw e;
        var m = String(e.detail || '').match(/'([a-z_]+)' column/), k = m && m[1];
        if (k && k in row) { SB_NOCOL[k] = 1; delete row[k]; if (k === 'addr') SB_NOADDR = true; continue; }
        if (!SB_NOADDR) { SB_NOADDR = true; ['addr', 'theme', 'skin', 'point', 'cover'].forEach(function (c) { SB_NOCOL[c] = 1; delete row[c]; }); continue; }
        throw e;
      }
    }
  }
  async function cySyncHomes(only) {        // 우리 쪽 홈 정보(이름·제목·소개·프사)를 친구도 보게
    if (!cyOn()) return;
    var ids = only ? [only] : ['me'].concat(friendIds().filter(function (p) { return !(people()[p] || {}).removed; }));
    for (var i = 0; i < ids.length; i++) {
      try {
        var row = await cyHomeRow(ids[i]), old = cyx.homes[ids[i]] || {};
        if (['name', 'title', 'intro', 'sex', 'birth', 'nick', 'avatar_url', 'addr', 'theme', 'skin', 'point', 'cover'].every(function (k) { return (old[k] || '') === (row[k] || ''); })) continue;
        await cyUpsertHome(row);
        cyx.homes[ids[i]] = Object.assign({}, old, row);
      } catch (e) { console.warn(e); }
    }
  }
  async function cyMigrate() {        // 예전에 체리톡 저장소에 있던 방명록 · 일촌평 · 기분 → Supabase로 한 번 옮김
    var g0 = insta.guest || [], i0 = insta.ilchon || [], m0 = insta.mood || {};
    if (!g0.length && !i0.length && !Object.keys(m0).length) return;
    try {
      for (var a = 0; a < g0.length; a++) { var g = g0[a]; await sb('ig_guest', { method: 'POST', prefer: 'resolution=ignore-duplicates', body: { id: SB.app + '_' + g.id, space: sbSpace(), host: cyHid(g.host), host_app: SB.app, author: cyHid(g.by), author_app: SB.app, author_name: cyNm(g.by), body: g.text, secret: false, reply: g.reply ? g.reply.text : (g.answered ? '' : null), reply_at: g.reply ? g.reply.at : null, at: g.at } }); }
      for (var b = 0; b < i0.length; b++) { var it = i0[b]; await sb('ig_ilchon?on_conflict=host,author', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { id: SB.app + '_' + it.id, space: sbSpace(), host: cyHid(it.host), host_app: SB.app, author: cyHid(it.by), author_app: SB.app, author_name: cyNm(it.by), nick: it.nick || '', body: it.text, at: it.at } }); }
      for (var p in m0) await cyPutHome(p, { mood: m0[p].m, mood_at: m0[p].at });
      await igSave(function (d) { delete d.guest; delete d.ilchon; delete d.mood; });
      loadCy();
    } catch (e) { console.warn('옮기기 실패', e); }
  }
  async function cyPutHome(pid, patch) {
    var row = Object.assign(await cyHomeRow(pid), patch);
    await cyUpsertHome(row);
    cyx.homes[pid] = Object.assign({}, cyx.homes[pid] || {}, row);
  }
  async function cyGuestAdd(host, text, secret) {
    var g = { id: (cyOn() ? SB.app + '_' : '') + uid('b'), host: host, by: 'me', text: text.slice(0, 400), at: stamp(), secret: !!secret };
    if (!cyOn()) { igSave(function (d) { (d.guest = d.guest || []).push(g); }, igPing); return; }
    cyx.guest.unshift(g); renderInsta();
    try { await sb('ig_guest', { method: 'POST', body: { id: g.id, space: sbSpace(), host: cyHid(host), host_app: cyApp(cyHid(host)), author: cyHid('me'), author_app: SB.app, author_name: cyNm('me'), avatar_url: (cyx.homes.me || {}).avatar_url || '', body: g.text, secret: g.secret, at: g.at } }); } catch (e) { fail(e); loadCy(); return; }
    if (String(host).indexOf('x:') !== 0) igPing();
  }
  async function cyGuestReply(id, text) {
    var at = stamp();
    if (!cyOn()) { igSave(function (d) { (d.guest || []).forEach(function (g) { if (g.id === id) { g.reply = { text: text, at: at }; g.answered = true; } }); }); return; }
    cyx.guest.forEach(function (g) { if (g.id === id) { g.reply = { text: text, at: at }; g.answered = true; } }); renderInsta();
    try { await sb('ig_guest?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: { reply: text, reply_at: at } }); } catch (e) { fail(e); loadCy(); }
  }
  async function cyGuestEdit(id) {
    var g = cyAllGuest().filter(function (x) { return x.id === id; })[0]; if (!g) return;
    var v = await editBox('방명록 수정', g.text || '', true); if (v == null || !v.trim()) return; v = v.trim().slice(0, 400);
    if (!cyOn()) { igSave(function (d) { (d.guest || []).forEach(function (x) { if (x.id === id) x.text = v; }); }); return; }
    g.text = v; renderInsta();
    try { await sb('ig_guest?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: { body: v } }); } catch (e) { fail(e); loadCy(); }
  }
  async function cyGuestDel(id) {
    if (!cyOn()) { igSave(function (d) { d.guest = (d.guest || []).filter(function (g) { return g.id !== id; }); }); return; }
    cyx.guest = cyx.guest.filter(function (g) { return g.id !== id; }); renderInsta();
    try { await sb('ig_guest?id=eq.' + encodeURIComponent(id), { method: 'DELETE' }); } catch (e) { fail(e); loadCy(); }
  }
  async function cyIlAdd(host, nick, text) {
    var it = { id: (cyOn() ? SB.app + '_' : '') + uid('i'), host: host, by: 'me', nick: nick.slice(0, 12), text: text.slice(0, 45), at: stamp() };
    if (!cyOn()) { igSave(function (d) { d.ilchon = (d.ilchon || []).filter(function (i) { return !(i.host === host && i.by === 'me'); }); d.ilchon.push(it); }); return; }
    cyx.ilchon = cyx.ilchon.filter(function (i) { return !(i.host === host && i.by === 'me'); }); cyx.ilchon.unshift(it); renderInsta();
    try { await sb('ig_ilchon?on_conflict=host,author', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { id: it.id, space: sbSpace(), host: cyHid(host), host_app: cyApp(cyHid(host)), author: cyHid('me'), author_app: SB.app, author_name: cyNm('me'), nick: it.nick, body: it.text, at: it.at } }); } catch (e) { fail(e); loadCy(); }
  }
  async function cyIlDel(id) {
    if (!cyOn()) { igSave(function (d) { d.ilchon = (d.ilchon || []).filter(function (i) { return i.id !== id; }); }); return; }
    cyx.ilchon = cyx.ilchon.filter(function (i) { return i.id !== id; }); renderInsta();
    try { await sb('ig_ilchon?id=eq.' + encodeURIComponent(id), { method: 'DELETE' }); } catch (e) { fail(e); loadCy(); }
  }
  async function cySetMood(m) {
    if (!cyOn()) { igSave(function (d) { d.mood = d.mood || {}; d.mood.me = { m: m, at: stamp() }; }); return; }
    cyx.homes.me = Object.assign({}, cyx.homes.me || {}, { mood: m }); renderInsta();
    try { await cyPutHome('me', { mood: m, mood_at: stamp() }); } catch (e) { fail(e); }
  }
  // ── 화면 ──
  var cyHist = [];        // 뒤로가기: 지나온 홈피 · 탭
  function cyBack() { if (igEra === 'now') { if (igN.list) igN.list = ''; else if (igN.who) igN.who = ''; else return; renderInsta(); return; } var p = cyHist.pop(); if (!p) return; cyS.who = p.who; cyS.tab = p.tab; cyS.folder = p.folder || ''; cyKeep(); renderInsta(); }
  function cyGo(who, tab, post) {
    var nw = who || cyS.who, nt = tab || 'home';
    if (nw !== cyS.who || (post && nt !== cyS.tab)) { cyHist.push({ who: cyS.who, tab: cyS.tab, folder: cyS.folder }); if (cyHist.length > 30) cyHist.shift(); }
    cyS.who = who || cyS.who; cyS.tab = tab || 'home'; if (post) cyS.folder = ''; cyKeep(); renderInsta();
    var F = $('#igFeed');
    if (post) { var el = cyRoot().querySelector('#cyp-' + CSS.escape(post)); if (el) el.scrollIntoView({ block: 'start' }); } else if (F) F.scrollTop = 0;
  }
  function igDetail(id) { var x = igFind(id); if (!x) return; if (!layer.hidden) closeLayer(); if (curTab !== 'vInsta' && !wide()) go('vInsta');
    if (x.era === 'now' || (x.story && !x.ext)) { if (igEra !== 'now') { igEra = 'now'; try { localStorage.setItem('ig_era', 'now'); } catch (e) {} } igN.who = x.by; igN.list = x.story ? '' : id; renderInsta(); return; }
    if (igEra === 'now') { igEra = ''; try { localStorage.setItem('ig_era', ''); } catch (e) {} }
    cyGo(x.by, 'photo', id); }
  function igProfile(who) { if (!layer.hidden) closeLayer(); if (igEra === 'now') { if (String(who).indexOf('mob:') === 0 || String(who).indexOf('x:') === 0) return; igN.who = who; igN.list = ''; renderInsta(); $('#igFeed').scrollTop = 0; return; } cyGo(who, 'home'); }
  function cyPhotoHTML(x, feed) {
    var own = !x.ext, cs = cyThread(x.comments), me = (x.likes || []).indexOf('me') >= 0, ln = igLikeN(x) ? igNum(igLikeN(x)) : 0;
    return '<article class="cyp igp" id="cyp-' + esc(x.id) + '" data-igp="' + esc(x.id) + '"><div class="cypt">' + (feed ? '<button type="button" class="cyby" data-cyhome="' + esc(x.by) + '"><span class="av" data-pid="' + esc(igAvPid(x.by)) + '"></span>' + esc(cyNm(x.by)) + '</button>' : '') + '<b>' + esc(cyTitle(x)) + '</b><span>' + cyDT(x.at, x.caption) + '</span>'
      + (own ? '<button type="button" class="cymo" data-igdel="' + esc(x.id) + '" aria-label="더 보기"><svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg></button>' : '') + '</div>'
      + igPhoto(x) + '<p class="cypc"></p>'
      + '<div class="cypa"><button type="button" class="cylk' + (me ? ' on' : '') + '" data-iglike="' + esc(x.id) + '">공감' + (ln ? ' <b>' + ln + '</b>' : '') + '</button>' + (x.sbId && !x.ext ? '<span class="cyshr">친구 공유</span>' : '') + '</div>'
      + '<div class="cycs">' + cs.map(function (c) { return '<button type="button" class="cycm' + (c.to ? ' rep' : '') + '" data-cyc="' + esc(x.id) + '|' + esc(c.id) + '"><b>' + esc(cyNm(c.by)) + '</b><span class="cyct"></span><em>(' + cyDT(c.at, c.text).slice(2) + ')</em></button>'; }).join('') + '</div>'
      + '<form class="cyci" data-cypost="' + esc(x.id) + '"><div class="cyto" hidden></div><input placeholder="댓글" maxlength="300" enterkeyhint="send"><button type="submit">확인</button></form></article>';
  }
  function cyFeedCard(x) {        // 피드: 싸이 사진첩 글 모양 (누구 홈피 글인지 위에)
    var cs = cyThread(x.comments), me = (x.likes || []).indexOf('me') >= 0, ln = igLikeN(x) ? igNum(igLikeN(x)) : 0, d = cyWhen(x.at, x.caption), all = cyPosts(x.by), no = all.length - all.map(function (y) { return y.id; }).indexOf(x.id);
    return '<article class="fdc" id="cyp-' + esc(x.id) + '" data-igp="' + esc(x.id) + '">'
      + '<div class="fdh"><button type="button" data-cyhome="' + esc(x.by) + '"><span class="av" data-pid="' + esc(igAvPid(x.by)) + '"></span><b>' + esc(cyNm(x.by)) + '</b> 님의 미니홈피</button>'
      + (!x.ext ? '<button type="button" class="cymo" data-igdel="' + esc(x.id) + '" aria-label="더 보기"><svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg></button>' : '') + '</div>'
      + '<div class="fdd"><span>' + (igRecent(x.at) ? '<b>' + igRecent(x.at) + '</b>' : '<b>' + cyDate(x.at, x.caption) + '</b> ' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + '. <i class="fdtm">' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + '</i>') + '</span><span>사진첩 · ' + no + '/' + all.length + '</span></div>'
      + '<div class="fdt">' + esc(cyTitle(x)) + '</div>'
      + '<div class="fdp">' + igPhoto(x) + '</div><p class="cypc"></p>'
      + '<div class="fdf"><button type="button" data-iglike="' + esc(x.id) + '"' + (me ? ' class="on"' : '') + '>공감 ' + ln + '</button><span>·</span><span>댓글 ' + cs.length + '</span></div>'
      + (cs.length ? '<div class="cycs">' + cs.map(function (c) { return '<button type="button" class="cycm' + (c.to ? ' rep' : '') + '" data-cyc="' + esc(x.id) + '|' + esc(c.id) + '"><b>' + esc(cyNm(c.by)) + '</b><span class="cyct"></span><em>(' + cyDT(c.at, c.text).slice(2) + ')</em></button>'; }).join('') + '</div>' : '')
      + '<form class="cyci" data-cypost="' + esc(x.id) + '"><div class="cyto" hidden></div><input placeholder="댓글" maxlength="300" enterkeyhint="send"><button type="submit">확인</button></form></article>';
  }
  function cyFillText(root, list) {        // 글은 textContent로 (줄바꿈 그대로)
    list.forEach(function (x) {
      var a = root.querySelector('#cyp-' + CSS.escape(x.id)); if (!a) return;
      var p = $('.cypc', a), tt = cyStrip(x.caption); if (p) { if (tt) p.textContent = tt; else p.remove(); }
      var cs = cyThread(x.comments); a.querySelectorAll('.cyct').forEach(function (s, i) { if (cs[i]) s.textContent = cyStrip(cs[i].text).replace(/^\s*@\S+\s*/, ''); });
    });
  }
  // ── PC 미니홈피: 원래 스킨(티스토리) 그대로 · Shadow DOM 안에서 그려서 앱 스타일과 안 섞이게 ──
  var cyHost = null, cySR = null;
  var CYX = ':host{display:block;height:100%;--a-acc:var(--acc);--a-card:var(--card);--a-line:var(--line);--a-ink:var(--ink);--a-sub:var(--sub);--a-his:var(--his);--a-hisInk:var(--hisInk);--a-bg:var(--bg);--a-soft:var(--accSoft);--a-mine:var(--mine);--a-mineInk:var(--mineInk);--a-chip:var(--chip)}'
    + '.cyw.theme-app{--skin:var(--a-his);--line:var(--a-line);--tab:var(--a-mine);--tab-dark:var(--a-mine);--point:var(--a-acc);--link:var(--a-acc);--head:var(--a-hisInk);--cv:var(--a-bg);--cv-line:var(--a-line);--cv-stitch:var(--a-card);background:var(--a-his)!important;color:var(--a-ink)}'
    + '.cyw.theme-app .panel,.cyw.theme-app .tab.on,.cyw.theme-app .tab.on::before{background:var(--a-card)!important;color:var(--a-ink)}'
    + '.cyw.theme-app .tab{color:var(--a-mineInk)!important}.cyw.theme-app .tab.on{color:var(--a-acc)!important;border-color:var(--a-line)!important}'
    + '.cyw.theme-app .heads .lh,.cyw.theme-app .heads .title{color:var(--a-hisInk)}.cyw.theme-app .heads .lh b,.cyw.theme-app .heads .url{color:var(--a-acc)!important}'
    + '.cyw.theme-app .owner b,.cyw.theme-app .lt-title,.cyw.theme-app .grunge,.cyw.theme-app .h{color:var(--a-acc)!important}.cyw.theme-app .lt-title{border-bottom-color:var(--a-line)}'
    + '.cyw.theme-app .intro,.cyw.theme-app .cap,.cyw.theme-app .txt,.cyw.theme-app .news li a,.cyw.theme-app .ilchon li,.cyw.theme-app .cnt td{color:var(--a-ink)}'
    + '.cyw.theme-app .gb-write{background:var(--a-soft)!important;border-color:var(--a-line)!important}.cyw.theme-app .gb-h,.cyw.theme-app .gb-r,.cyw.theme-app .cmts{background:var(--a-chip)!important}.cyw.theme-app .gb,.cyw.theme-app .h,.cyw.theme-app .news li,.cyw.theme-app .cnt td,.cyw.theme-app .ilchon li{border-color:var(--a-line)!important}'
    + '.cyw.theme-app .photo,.cyw.theme-app .album .pic,.cyw.theme-app .mm{background-color:var(--a-chip)!important;border-color:var(--a-line)!important}.cyw.theme-app .gray{color:var(--a-sub)}'
    + '.cyw.theme-app .bubble{color:#222}.cyw.theme-app input,.cyw.theme-app textarea,.cyw.theme-app select{background-color:var(--a-card)!important;color:var(--a-ink);border-color:var(--a-line)!important}.cyw.theme-app .btn{background:var(--a-chip);color:var(--a-ink);border-color:var(--a-line)}'
    + '.cyw.theme-app .rscroll{scrollbar-color:var(--a-line) transparent}'
    + '.cyw.theme-app .ptable th{background:var(--a-chip)!important;color:var(--a-sub)!important}.cyw.theme-app .ptable th,.cyw.theme-app .ptable td{border-color:var(--a-line)!important}.cyw input[type=radio],.cyw input[type=checkbox]{accent-color:var(--point)}'
    + '.cyw::before{position:absolute!important}.cyw.theme-goth{padding-top:70px!important}.cyw{min-height:100%;align-items:center!important;justify-content:center!important;padding:12px!important;background-attachment:scroll!important}'
    + '.cyw.cc .ptable th{background:color-mix(in srgb,var(--skin) 22%,#fff)!important}.cyw.cc .h,.cyw.cc .h span,.cyw.cc .grunge,.cyw.cc .lt-title,.cyw.cc .owner b,.cyw.cc .news li a,.cyw.cc .cnt td b{color:var(--point)!important}.cyw.cc .h,.cyw.cc .lt-title{border-color:color-mix(in srgb,var(--point) 30%,#fff)!important}.cyw.cc .heads .lh,.cyw.cc .heads .url,.cyw.cc .heads .title{color:var(--point)!important}#deco{position:absolute!important;overflow:hidden}:host{display:flex!important;flex-direction:column}.cyw{flex:1 0 auto;box-sizing:border-box}'
    + '.intro,.cap,.gb-b .txt{white-space:pre-wrap;word-break:keep-all}'
    + '.picimg{width:auto!important;max-width:100%;max-height:none!important;object-fit:initial!important;cursor:zoom-in}'
    + '.album .pic{flex-direction:column;gap:6px;padding:12px;text-align:center;color:#999;line-height:1.6}'
    + '.cmts [data-cyc]{cursor:pointer}.cmts .rep{padding-left:12px}.cmts .rep::before{content:"ㄴ ";color:#bbb}'
    + '.cyto{font-size:11px;color:var(--point);cursor:pointer;white-space:nowrap;align-self:center}.cyto::after{content:" ×";color:#aaa}'
    + '.meta a{cursor:pointer}.meta a.on{color:var(--point)}'
    + '.gb-h .act a{margin-left:6px;cursor:pointer;color:#999}'
    + '.mood[data-cymood]{cursor:pointer}.owner .adm{float:right;font-size:11px;color:#999;cursor:pointer}'
    + '.folders li::before{content:"";}'
    + '.wave select{font-family:inherit}'
    + '.news li .tag.n{color:var(--link)}'
    + '.gb-write .mm{cursor:pointer}'
    + '.cyw.win{padding:0!important;background-color:var(--skin)!important;background-image:var(--skin-img)!important;background-size:220px 220px!important;background-attachment:scroll!important}'
    + '.cyw.win #deco,.cyw.win .wingimg,.cyw.win::before{display:none!important}.cyw.win .skin{border-radius:0!important;box-shadow:none!important}'
    + '.cyw.theme-goth .skin{overflow:visible!important}.cyw.theme-goth{overflow:hidden}'
    + '.lt-back{display:block;margin:-2px 0 6px;font-size:11px;color:#999;cursor:pointer}'
    + '.lt-new{display:block;margin-top:10px;font-size:11px;color:#999;cursor:pointer}'
    + '.hompy{width:1006px!important}.dotline{padding:14px 74px 18px 20px!important}.sidew{display:none!important}'
    + '.cyadm td{vertical-align:middle}.cyadm input:not([type=radio]):not([type=checkbox]):not([type=color]),.cyadm textarea{border:1px solid #bbb;padding:3px 5px;font:inherit}.cyadm input[type=color]{width:28px;height:20px;padding:0;border:1px solid #bbb;vertical-align:middle}'
    + '.cyw.pcf{font-family:var(--appfont,Pretendard),Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif!important;-webkit-font-smoothing:antialiased}.cyw.pcf input,.cyw.pcf textarea,.cyw.pcf select,.cyw.pcf button,.cyw.pcf .btn{font-family:inherit!important}.cyw.pcf.theme-basic .grunge,.cyw.pcf.theme-basic #counter{font-family:inherit!important}'
    + '.secret{font-style:normal}#roomCanvas{position:absolute;inset:0;width:100%;height:100%;image-rendering:pixelated;pointer-events:none}#roomSvg.ghost{opacity:0}.room-ctrl{margin:0 0 14px}';
  function cyRoomOf(who) { return who === 'me' ? { kind: 'miso', name: '천사하우스 203호' } : who === 'main' ? { kind: 'seomir', name: '천사하우스 1층' } : null; }      // 미니룸: 나 · 서미르
  function cyLines(who) {        // 미니미 말풍선: 관리에서 정한 말, 없으면 그 사람이 요즘 한 짧은 말
    var own = String(igCfg(who).lines || '').split('\n').map(function (t) { return t.trim(); }).filter(Boolean);
    if (own.length) return own;
    var c = ((stores.main || {}).chat || []).filter(function (m) { return (who === 'me' ? m.from === 'me' : m.from === 'ai') && !m.img && !m.sticker; }).map(function (m) { return vis(m.text).replace(/\*/g, '').trim(); })
      .filter(function (t) { return t && t.length <= 16 && !/^\(/.test(t); });
    var out = []; for (var i = c.length - 1; i >= 0 && out.length < 12; i--) if (out.indexOf(c[i]) < 0) out.push(c[i]);
    return out;
  }
  function cySkinOn() { return HOMPY ? innerWidth >= 760 : wide() && document.documentElement.classList.contains('cywide'); }
  function cyRoot() { return cyHost && cyHost.isConnected ? cySR : document; }
  function cyTheme(who) { var t = igCfg(who).theme; return t === 'goth' || t === 'basic' ? t : 'app'; }      // 기본: 앱 테마 색
  function cyMMsrc(pid) {
    if (!window.CYMM) return '';
    var s = pid === 'main' ? 'seomir' : '';
    if (pid === 'me') { var k = null; try { k = localStorage.getItem('cherry_mm'); } catch (e) {} if (k != null && k !== '') return window.CYMM.mmPreset(+k); if (/채미소/.test(cyNm('me'))) s = 'miso'; }
    if (s) return window.CYMM.img(s, 1);
    var h = 0, n = cyNm(pid); for (var i = 0; i < n.length; i++) h += n.charCodeAt(i);
    return window.CYMM.mmPreset(h % 8);
  }
  function cyShadow(L) {
    if (!cyHost) {
      cyHost = document.createElement('div'); cyHost.className = 'cyhost';
      cySR = cyHost.attachShadow({ mode: 'open' });
      cySR.innerHTML = '<link rel="stylesheet" href="cy/skin.css?v=1"><style>' + CYX + '</style><div class="cyw"></div>';
      $('link', cySR).onload = function () { if (cySkinOn()) cyFit(); };
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (cySkinOn()) cyFit(); });
      cySR.addEventListener('click', function (e) {
        var pi = e.target.closest('.picimg'); if (pi && pi.src) { var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = pi.src; v.onclick = function () { v.remove(); }; document.body.appendChild(v); return; }
        var mm = e.target.closest('.gb-write .mm'); if (mm && window.CYMM) { var k = 0; try { k = ((+localStorage.getItem('cherry_mm') || 0) + 1) % window.CYMM.mmCount(); localStorage.setItem('cherry_mm', String(k)); } catch (er) {} renderInsta(); return; }
        if (e.target.closest('[data-cynew]')) { igPostNew(); return; }
        if (e.target.closest('[data-cyback]')) { cyBack(); return; }
        if (e.target.closest('[data-admsave]')) { cyAdmSave(cyS.who); return; }
        if (e.target.closest('[data-admphoto]')) { cyPhotoPick(cyS.who); return; }
        var sa = e.target.closest('[data-sact]'); if (sa) {
          if (sa.dataset.sact === 'note') { cyNote(cyS.who); return; }
          if (sa.dataset.sact === 'fr') { cyFrPage(); return; }
          if (sa.dataset.sact === 'ilchon') { cyGo(cyS.who, 'home'); setTimeout(function () { var i = cySR.querySelector('.cyit0'); if (i) i.focus(); }, 60); return; }
        }
        if (cyClick(e)) return; igFeedClick(e);
      });
      cySR.addEventListener('submit', cySubmit);
      cySR.addEventListener('contextmenu', function (e) { var g = e.target.closest('[data-cywho]'); if (g) { e.preventDefault(); cyWhoMenu(g.dataset.cywho); } });
      cySR.addEventListener('change', function (e) {
        var W0 = $('.cyw', cySR);
        if (e.target.matches('[data-adm="pre"]') && e.target.value !== '') { var p = CYPRE[+e.target.value], rs = W0.querySelector('[data-adm="colreset"]'); W0.querySelector('[data-adm="skin"]').value = p[1] || '#95bbea'; W0.querySelector('[data-adm="point"]').value = p[2] || '#930501'; if (rs) rs.checked = !p[1] && !p[2]; var cvq = W0.querySelector('[data-adm="cover"]'); if (cvq) { cvq.value = p[3] || '#e6e6e6'; cvq._set = !!p[3]; } var thq = W0.querySelector('[data-adm="theme"]'); if (thq && p[4]) thq.value = p[4]; if (!p[1] && !p[2] && rs) rs.checked = true; return; }
        if (e.target.matches('[data-adm="skin"],[data-adm="point"],[data-adm="cover"]')) { if (e.target.dataset.adm === 'cover') e.target._set = true; var pr = W0.querySelector('[data-adm="pre"]'), rs2 = W0.querySelector('[data-adm="colreset"]'); if (pr) pr.value = ''; if (rs2) rs2.checked = false; return; } if (e.target.matches('.wave select') && e.target.value) { haptic(); if (e.target.value === '__fr') { e.target.value = ''; cyFrPage(); return; } cyGo(e.target.value, 'home'); } });
    }
    if (cyHost.parentNode !== L) { L.innerHTML = ''; L.appendChild(cyHost); }
    return cySR;
  }
  function cySkin(L, c) {
    var who = c.who, isX = c.isX, inf = c.inf, posts = c.posts, shared = c.shared, th = cyTheme(who);
    var R = cyShadow(L), W = $('.cyw', R); L.style.background = '';
    W.className = (PC ? 'pcf ' : '') + 'cyw ' + (th === 'app' ? 'theme-basic theme-app own-seomir' : 'theme-' + th + ' own-' + (th === 'basic' ? 'seomir' : 'miso')) + (HOMPY ? ' win' : '');
    document.documentElement.classList.add('cyskinon');
    var cc = igCfg(who);
    ['--skin', '--a-his'].forEach(function (k) { if (cc.skin) W.style.setProperty(k, cc.skin); else W.style.removeProperty(k); });
    ['--point', '--link', '--a-acc', '--tab', '--tab-dark', '--a-mine'].forEach(function (k) { if (cc.point) W.style.setProperty(k, cc.point); else W.style.removeProperty(k); });
    var cvs = cc.cover ? { '--cv': cc.cover, '--cv-line': 'color-mix(in srgb,' + cc.cover + ',#000 22%)', '--cv-stitch': 'color-mix(in srgb,' + cc.cover + ' 35%,#fff)' }
      : cc.skin ? { '--cv': 'color-mix(in srgb,' + cc.skin + ',#000 7%)', '--cv-line': 'color-mix(in srgb,' + cc.skin + ',#000 22%)', '--cv-stitch': '#fff' } : {};
    ['--cv', '--cv-line', '--cv-stitch'].forEach(function (k) { if (cvs[k]) W.style.setProperty(k, cvs[k], 'important'); else W.style.removeProperty(k); });
    W.classList.toggle('cc', !!(cc.skin || cc.point || cc.cover));
    if (cc.point) W.style.setProperty('--a-mineInk', '#fff'); else W.style.removeProperty('--a-mineInk');
    var tabs = c.tabs;
    var ring = '<span class="ring"><svg width="20" height="7" viewBox="0 0 20 7"><rect x="1" y="1" width="18" height="5" rx="2.5" fill="#d6d6dc" stroke="#7a7a84" stroke-width="1"/><rect x="4" y="2" width="12" height="1" fill="#fff"/></svg></span>';
    var left;
    if (cyS.tab === 'photo') {
      left = (cyHist.length ? '<a class="lt-back" data-cyback>◀ 뒤로</a>' : '') + '<div class="lt-title">사진첩 폴더</div><ul class="folders">' + [''].concat(c.folders).map(function (f) { var n = f ? posts.filter(function (x) { return x.folder === f; }).length : posts.length; return '<li data-cyfold="' + esc(f) + '"' + (f === cyS.folder ? ' class="on"' : '') + '>' + esc(f || '전체') + ' <span>(' + n + ')</span></li>'; }).join('') + '</ul>' + (who === 'me' ? '<a class="lt-new" data-cynew>+ 사진 올리기</a>' : '');
    } else {
      left = (cyHist.length ? '<a class="lt-back" data-cyback>◀ 뒤로</a>' : '') + (shared ? '<div class="mood"' + (who === 'me' ? ' data-cymood' : '') + '>TODAY IS... <b>- ' + esc(cyMood(who)) + '</b></div>' : '')
        + '<div class="photo" data-cyph="' + esc(who) + '"></div><div class="intro"></div>'
        + '<div class="owner"><b>' + esc(cyNm(who)) + '</b> <span class="gray">' + esc(((inf.sex === 'm' ? '♂' : inf.sex === 'f' ? '♀' : '') + ' ' + (inf.birth || '')).trim()) + '</span></div>'
        + '<div class="wave"><select><option value="">파도타기</option>' + c.ppl.filter(function (p) { return p !== who; }).map(function (p) { var n = cyInfo(p).nick; return '<option value="' + esc(p) + '">' + esc(cyNm(p) + (n ? ' (' + n + ')' : '')) + '</option>'; }).join('') + '<option value="__fr">일촌 관리</option>' + '</select></div>';
    }
    var body = '';
    if (cyS.tab === 'home') {
      var gl = cyGuest(who), d0 = ymd(new Date());
      var news = posts.map(function (x) { return { k: cyKey(x.at, x.caption), h: '<li><span class="tag">[사진첩]</span><a data-cyopen="' + esc(x.id) + '">' + esc(cyTitle(x)) + '</a></li>' }; })
        .concat(shared ? gl.map(function (g) { return { k: cyKey(g.at, g.text), h: '<li><span class="tag">[방명록]</span><a data-cytab="guest">' + esc(g.hidden ? '비밀글입니다' : cyStrip(g.text).split('\n')[0]) + '</a></li>' }; }) : [])
        .sort(function (a, b) { return b.k - a.k; }).slice(0, 4);
      body += '<div class="h"><span class="grunge"><i>U</i>pdated news</span></div><div class="news"><ul>' + (news.map(function (n) { return n.h; }).join('') || '<li class="gray">새 글이 없습니다.</li>') + '</ul>'
        + '<table class="cnt" id="cntTable"><tr><td>사진첩</td><td class="n"><b>' + posts.filter(function (x) { return dayOf(x.at) === d0; }).length + '</b>/' + posts.length + '</td></tr>'
        + (shared ? '<tr class="cnt-guest"><td>방명록</td><td class="n"><a class="gray" data-cytab="guest">보기 ▸</a></td></tr>' : '') + '</table></div>';
      if (who === 'me') {
        var nw = cyFeed().slice(0, 6);
        body += '<div class="h"><span class="grunge">Ilchon <i>n</i>ews</span><small><a class="gray" data-cytab="feed">더 보기 ▸</a></small></div><div class="news"><ul>' + (nw.map(function (x) { return '<li><span class="tag n">' + esc(cyNm(x.by)) + '</span><a data-cyopen="' + esc(x.id) + '">' + esc(cyTitle(x)) + '</a></li>'; }).join('') || '<li class="gray">새 글이 없습니다.</li>') + '</ul></div>';
      }
      if (cyRoomOf(who)) body += '<div class="h"><span class="grunge">Mini<i>r</i>oom</span> <small>' + esc(cyRoomOf(who).name) + '</small></div><div class="room" id="room"></div><div class="room-ctrl"></div>';
      if (shared) {
        var il = cyIlchon(who);
        body += '<div class="h"><span class="grunge">What <i>f</i>riends say</span></div>'
          + (who !== 'me' ? '<form class="ilchon-form" data-cyf="il"><input class="cynk" placeholder="일촌명" maxlength="12" style="flex:0 0 120px"><input class="cyit0" placeholder="일촌평" maxlength="45"><button class="btn">확인</button></form>' : '')
          + '<ul class="ilchon">' + il.map(function (i) { return '<li data-cyil="' + esc(i.id) + '">· <span class="t"></span> <span class="who">(' + esc((i.nick ? i.nick + ' ' : '') + cyNm(i.by)) + ')</span><span class="d">' + cyDate(i.at, i.text) + '</span></li>'; }).join('') + '</ul>';
      }
    } else if (cyS.tab === 'photo' || cyS.tab === 'feed') {
      var list = cyS.tab === 'feed' ? cyFeed() : (cyS.folder ? posts.filter(function (x) { return x.folder === cyS.folder; }) : posts);
      body += '<div class="h"><span>' + (cyS.tab === 'feed' ? '새 글' : '사진첩 &gt; ' + esc(cyS.folder || '전체')) + '</span><small>' + list.length + '개</small></div>'
        + (list.map(function (x) {
          var me = (x.likes || []).indexOf('me') >= 0, ln = igLikeN(x) ? igNum(igLikeN(x)) : 0, cs = cyThread(x.comments);
          return '<div class="album" id="cyp-' + esc(x.id) + '"><div>' + (cyS.tab === 'feed' ? '<a class="gray" data-cyhome="' + esc(x.by) + '">[' + esc(cyNm(x.by)) + ']</a> ' : '') + '<b>' + esc(cyTitle(x)) + '</b> <span class="gray small">' + cyDT(x.at, x.caption) + '</span>'
            + (!x.ext ? ' <a class="gray small" style="float:right" data-igdel="' + esc(x.id) + '">관리</a>' : '') + '</div>'
            + (x.imgUrl ? '<img class="picimg" src="' + esc(x.imgUrl) + '" alt="">' : x.img ? '<img class="picimg" data-cyimg="' + esc(x.img) + '" alt="">' : '<div class="pic"></div>')
            + '<div class="cap"></div><div class="meta"><a data-iglike="' + esc(x.id) + '"' + (me ? ' class="on"' : '') + '>공감 ' + ln + '</a>' + (x.folder ? ' · 폴더 : ' + esc(x.folder) : '') + (x.sbId && !x.ext ? ' · 친구 공유' : '') + '</div>'
            + '<div class="cmts">' + cs.map(function (cm) { return '<div data-cyc="' + esc(x.id) + '|' + esc(cm.id) + '"' + (cm.to ? ' class="rep"' : '') + '><span class="who">' + esc(cyNm(cm.by)) + '</span> : <span class="t"></span> <span class="gray">(' + cyDT(cm.at, cm.text).slice(2) + ')</span></div>'; }).join('')
            + '<form class="cmt-form" data-cyf="ci" data-cypost="' + esc(x.id) + '"><span class="cyto" hidden></span><input placeholder="댓글" maxlength="300"><button class="btn">확인</button></form></div></div>';
        }).join('') || '<div class="gray">사진이 없습니다.</div>');
    } else if (cyS.tab === 'admin') {
      var cc0 = igCfg(who), thm0 = cyTheme(who), inp = function (k, v, ph, ml) { return '<input data-adm="' + k + '" value="' + esc(v || '') + '" placeholder="' + esc(ph || '') + '" maxlength="' + (ml || 40) + '" style="width:100%">'; };
      body += '<div class="h">관리</div><table class="ptable cyadm">'
        + '<tr><th>프사</th><td><a class="btn" data-admphoto>바꾸기</a></td></tr>'
        + '<tr><th>이름</th><td>' + inp('name', cc0.name, pid0n(who), 30) + '</td></tr>'
        + '<tr><th>홈피 제목</th><td>' + inp('title', cc0.title, (cc0.name || pid0n(who)) + '의 미니홈피') + '</td></tr>'
        + '<tr><th>소개</th><td><textarea data-adm="intro" rows="4" maxlength="200" style="width:100%;resize:vertical" placeholder="' + esc(inf.intro || '') + '"></textarea></td></tr>'
        + '<tr><th>성별</th><td>' + [['', '안 보이기'], ['m', '♂'], ['f', '♀']].map(function (o) { return '<label style="margin-right:10px"><input type="radio" name="admsx" value="' + o[0] + '"' + ((cc0.sex || '') === o[0] ? ' checked' : '') + '> ' + o[1] + '</label>'; }).join('') + '</td></tr>'
        + (cyRoomOf(who) ? '<tr><th>미니미 대사</th><td><textarea data-adm="lines" rows="4" maxlength="400" style="width:100%;resize:vertical" placeholder="한 줄에 하나씩"></textarea></td></tr>' : '')
        + '<tr><th>생일</th><td>' + inp('birth', cc0.birth, '1981.12.25', 12) + '</td></tr>'
        + '<tr><th>일촌명</th><td>' + inp('nick', cc0.nick, '', 12) + '</td></tr>'
        + '<tr><th>주소</th><td>' + inp('id', cc0.id, '', 30) + '</td></tr>'
        + '<tr><th>스킨</th><td><select data-adm="theme">' + [['app', '기본'], ['goth', '채미소']].concat(thm0 === 'basic' ? [['basic', '하늘색']] : []).map(function (o) { return '<option value="' + o[0] + '"' + (thm0 === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></td></tr>'
        + '<tr><th>테마</th><td><select data-adm="pre"><option value="">직접 고르기</option>' + CYPRE.map(function (p, i) { return '<option value="' + i + '"' + ((cc0.skin || '') === p[1] && (cc0.point || '') === p[2] && (!p[4] || p[4] === (thm0 === 'goth' ? 'goth' : 'app')) ? ' selected' : '') + '>' + p[0] + '</option>'; }).join('') + '</select></td></tr>'
        + '<tr><th>홈피 색</th><td><label>바탕 <input type="color" data-adm="skin" value="' + esc(cc0.skin || '#95bbea') + '"></label> <label style="margin-left:10px">포인트 <input type="color" data-adm="point" value="' + esc(cc0.point || '#930501') + '"></label> <label style="margin-left:10px">수첩 <input type="color" data-adm="cover" value="' + esc(cc0.cover || '#e6e6e6') + '"></label> <label style="margin-left:10px"><input type="checkbox" data-adm="colreset"' + (cc0.skin || cc0.point ? '' : ' checked') + '> 기본 색</label></td></tr>'
        + '</table><div style="text-align:right;margin-top:10px"><button class="btn" data-admsave>저장</button></div>';
    } else {
      var gs = cyGuest(who), host = cyNm(who);
      body += '<div class="h">방명록 <small>총 ' + gs.length + '개</small></div>'
        + '<form class="gb-write" data-cyf="gw"><div class="mm">' + cyMMsrc('me') + '</div><div class="f"><textarea maxlength="400"></textarea><div class="row"><label><input type="checkbox"> 비밀로 하기</label><button class="btn">확인</button></div></div></form>'
        + gs.map(function (g, i) {
          var mine = g.by === 'me', canDel = mine || who === 'me' || (!isX && g.host !== 'me');
          return '<div class="gb" data-cyg="' + esc(g.id) + '" data-cywho="' + esc(g.by) + '"><div class="gb-h"><span><span class="no">NO.' + (gs.length - i) + '</span> <span class="who" data-cywho="' + esc(g.by) + '" style="cursor:pointer">' + esc(cyNm(g.by)) + '</span>' + (g.secret && !g.hidden ? ' <span class="gray">(비밀글)</span>' : '') + '</span><span class="gray">(' + cyDate(g.at, g.text) + ')<span class="act">'
            + (who === 'me' && !mine && !g.hidden && !(g.reply && g.reply.text) ? '<a data-cygrep="' + esc(g.id) + '">답글</a>' : '') + (canDel && !g.hidden ? '<a data-cygedit="' + esc(g.id) + '">수정</a>' : '') + (canDel ? '<a data-cygdel="' + esc(g.id) + '">삭제</a>' : '') + '</span></span></div>'
            + '<div class="gb-b"><div class="mm" data-cywho="' + esc(g.by) + '" style="cursor:pointer">' + cyMMsrc(g.by) + '</div><div class="txt">' + (g.hidden ? '<span class="secret">비밀글입니다.</span>' : '') + '</div></div>'
            + (g.reply && g.reply.text ? '<div class="gb-r"><span class="who">' + esc(host) + '</span> : <span class="t"></span>' + (!isX ? ' <a class="gray small" data-cygredit="' + esc(g.id) + '">수정</a>' : '') + '</div>' : '') + '</div>';
        }).join('');
    }
    var rs0 = $('.rscroll', W), rkey = who + '|' + cyS.tab + '|' + cyS.folder, rsame = rs0 && W.dataset.rkey === rkey, rst = rs0 ? rs0.scrollTop : 0, rsh = rs0 ? rs0.scrollHeight : 0;        // 공감 · 댓글로 다시 그려도 보던 자리 그대로
    W.innerHTML = '<div id="deco"><img src="cy/deco1.png" style="right:-30px; top:170px; width:320px" alt=""><img src="cy/deco2.png" style="left:10px; bottom:40px; width:170px" alt=""><img src="cy/deco3.png" style="left:-50px; top:-40px; width:420px" alt=""><img src="cy/deco4.png" style="right:-30px; top:30px; width:150px" alt=""><img src="cy/deco5.png" style="left:-20px; top:40%; width:140px" alt=""><img src="cy/deco6.png" style="right:-30px; bottom:-30px; width:180px" alt=""><img src="cy/deco7.png" style="left:calc(50% + 220px); bottom:4px; width:96px" alt=""></div>'
      + '<div class="hompy"><img class="wingimg" src="cy/deco8.png" alt=""><div class="skin"><div class="dotline"><div class="cornerpic"></div><svg class="coversvg"></svg>'
      + '<div class="heads"><div class="lh" id="counter">TODAY <b>' + c.td.t + '</b> | TOTAL ' + c.td.total.toLocaleString() + '</div><div class="rh"><span class="title"></span><span class="url"></span></div></div>'
      + '<div class="cols"><div class="tabs">' + tabs.map(function (t) { return '<div class="tab' + (t[0] === cyS.tab ? ' on' : '') + '" ' + (t[0] === 'edit' ? 'data-cyedit' : 'data-cytab="' + t[0] + '"') + '><span class="tx">' + t[1] + '</span></div>'; }).join('') + '</div>'
      + '<div class="rings">' + ring + ring + ring + ring + '</div><div class="panel left">' + left + '</div>'
      + '<div class="panel right"><div class="rscroll"><div class="sec on">' + body + '</div></div></div></div></div></div></div>';
    W.dataset.rkey = rkey;
    if (rsame && rst > 0) { var rs1 = $('.rscroll', W); if (rs1) keepScroll(rs1, rst, rsh); }
    var rmW = $('#room', W); if (rmW && window.CYROOM) try { window.CYROOM.show(rmW, cyRoomOf(who).kind, cyLines(who), cyRoomPub(who)); } catch (e) { console.warn(e); }
    $('.heads .title', W).textContent = c.title; var ad = isX ? (cyHome(who).addr || '') : (igCfg(who).id || (who === 'me' ? '' : who)); $('.heads .url', W).textContent = ad ? 'http://www.cyworld.com/' + ad : '';
    var ip = $('.intro', W); if (ip) ip.textContent = inf.intro || '';
    var ita = W.querySelector('textarea[data-adm="intro"]'); if (ita) ita.value = igCfg(who).intro || '';
    var ila = W.querySelector('textarea[data-adm="lines"]'); if (ila) ila.value = igCfg(who).lines || '';
    W.querySelectorAll('textarea[data-adm]').forEach(function (t) {        // 관리 칸: 글 길이만큼 늘어나게 (칸 안 스크롤 없이)
      t.style.resize = 'none'; t.style.overflow = 'hidden';
      var fit = function () { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
      t.oninput = fit; requestAnimationFrame(fit);
    });
    var ira = W.querySelector('textarea[data-adm="room"]'); if (ira) ira.value = igCfg(who).room || '';
    W.querySelectorAll('input[type=color][data-adm]').forEach(function (x) { x.oninput = function () { var r = W.querySelector('[data-adm="colreset"]'); if (r) r.checked = false; }; });
    cyIlchon(who).forEach(function (i) { var b = W.querySelector('[data-cyil="' + CSS.escape(i.id) + '"] .t'); if (b) b.textContent = cyStrip(i.text); });
    if (cyS.tab === 'guest') cyGuest(who).forEach(function (g) { var b = W.querySelector('[data-cyg="' + CSS.escape(g.id) + '"]'); if (!b) return; if (!g.hidden) $('.txt', b).textContent = cyStrip(g.text); var r = $('.gb-r .t', b); if (r) r.textContent = g.reply.text; });
    if (cyS.tab === 'photo' || cyS.tab === 'feed') (cyS.tab === 'feed' ? cyFeed() : posts).forEach(function (x) {
      var a = W.querySelector('#cyp-' + CSS.escape(x.id)); if (!a) return;
      $('.cap', a).textContent = cyStrip(x.caption); var pc = $('.pic', a); if (pc) pc.textContent = x.desc || '';
      var cs = cyThread(x.comments); a.querySelectorAll('.cmts [data-cyc] .t').forEach(function (s, i) { if (cs[i]) s.textContent = cyStrip(cs[i].text); });
    });
    W.querySelectorAll('img[data-cyimg]').forEach(function (im) { var k = im.dataset.cyimg; (igImg[k] ? Promise.resolve(igImg[k]) : Core.imageURL(k).then(function (u) { igImg[k] = u; return u; })).then(function (u) { if (u) im.src = u; }).catch(function () {}); });
    var ph = $('.photo', W); if (ph) {
      var pid = ph.dataset.cyph, set = function (u) { if (u) { ph.style.background = '#000 url("' + u + '") center 30% / cover no-repeat'; ph.dataset.src = u; } };
      if (pid.indexOf('x:') === 0) set(extAv[pid]); else if (pphoto(pid)) Core.imageURL(pphoto(pid)).then(set).catch(function () {});
    }
    requestAnimationFrame(cyFit); setTimeout(cyFit, 400);
  }
  function cySideHTML(who, isX, posts) {
    var st = cyStats(who, posts), other = who !== 'me' && !isX;
    return '<div class="sidew"><div class="sbox"><div class="shead">싸이월드 홈</div><div class="sbody">'
      + '<div class="stat"><span>액티브</span><i><b style="width:' + st.a + '%"></b></i></div><div class="stat"><span>페이머스</span><i><b style="width:' + st.f + '%"></b></i></div><div class="stat"><span>프렌들리</span><i><b style="width:' + st.r + '%"></b></i></div>'
      + '<div class="sline">자랑 중인 심볼이 없습니다</div>'
      + '<div class="sline"><a data-cytab="feed">스크랩</a> <b>' + st.scrap + '</b> <span class="gray">|</span> <a data-cytab="home">즐겨찾기</a> <b>' + st.fav + '</b></div>'
      + (who === 'me' && cyOn() ? '<div class="sbtns"><button type="button" data-sact="fr">일촌 관리</button></div>' : '')
      + (other ? '<div class="sbtns"><button type="button" data-sact="ilchon">일촌평</button><button type="button" data-sact="note">쪽지</button><button type="button" data-cytab="guest">방명록</button></div>' : '')
      + '</div></div></div>';
  }
  function cyStats(who, posts) {        // 싸이월드 홈 상자: 실제 활동으로 셈
    var d14 = Date.now() - 14 * 864e5, all = insta.posts.concat(ext.posts).map(extView), cl = function (n) { return Math.max(4, Math.min(96, Math.round(n))); };
    var gIn = cyGuest(who).length, gOut = cyAllGuest().filter(function (g) { return g.by === who && g.host !== who; }).length;
    var likesIn = posts.reduce(function (n, x) { return n + (x.likes || []).length; }, 0) + posts.reduce(function (m, x) { return Math.max(m, x.likeN || 0); }, 0) / 40;
    var cOut = all.reduce(function (n, x) { return n + (x.comments || []).filter(function (c) { return c.by === who && x.by !== who; }).length; }, 0);
    var ilOut = cyAllIl().filter(function (i) { return i.by === who; }).length;
    return {
      a: cl(8 + posts.filter(function (x) { return Date.parse(x.at) > d14; }).length * 14 + gOut * 4),
      f: cl(8 + likesIn * 3 + gIn * 4 + cyIlchon(who).length * 6),
      r: cl(8 + cOut * 5 + gOut * 6 + ilOut * 10),
      scrap: all.filter(function (x) { return x.by !== who && (x.likes || []).indexOf(who) >= 0; }).length,
      fav: cyIlchon(who).length
    };
  }
  function cyNote(pid) {        // 쪽지 → 그 사람이랑 현대 문자방
    var ex = groups().find(function (g) { return g.era === 'now' && (g.members || []).length === 1 && g.members[0] === pid; });
    if (ex) { openRoom(ex.id); return; }
    var nid = pid + '-now';
    saveRooms(function (rs) { if (!rs.some(function (g) { return g.id === nid; })) rs.push({ id: nid, name: pname(pid), members: [pid], era: 'now' }); }).then(function () { openRoom(nid); });
  }
  async function cyAdmSave(who) {        // PC 관리 탭 저장
    var Wr = $('.cyw', cySR).querySelector('[data-adm="room"]'); if (Wr && Wr.value.trim() && !cyRoomDec(Wr.value)) { toast('미니룸 코드를 못 읽었습니다'); return; }
    var W = $('.cyw', cySR), g = function (k) { var el = W.querySelector('[data-adm="' + k + '"]'); return el ? el.value.trim() : ''; };
    var rs = W.querySelector('[data-adm="colreset"]'), sx = W.querySelector('input[name=admsx]:checked'), th = W.querySelector('[data-adm="theme"]');
    var v = { name: g('name'), title: g('title'), intro: g('intro'), sex: sx ? sx.value : '', birth: g('birth'), nick: g('nick'), lines: W.querySelector('[data-adm="lines"]') ? g('lines') : (igCfg(who).lines || ''), room: W.querySelector('[data-adm="room"]') ? g('room').replace(/\s+/g, '') : (igCfg(who).room || ''), freq: igCfg(who).freq || '', id: g('id').replace(/^@/, '').replace(/\s+/g, '_'), theme: th && th.value !== 'app' ? th.value : '' };
    if (!(rs && rs.checked)) { v.skin = g('skin'); v.point = g('point'); var cvI = W.querySelector('[data-adm="cover"]'); if (cvI && (cvI._set || igCfg(who).cover)) v.cover = g('cover'); }
    Object.keys(v).forEach(function (k) { if (!v[k]) delete v[k]; });
    try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.ig = d.ig || {}; if ((d.ig[who] || {}).off) v.off = true; if (Object.keys(v).length) d.ig[who] = v; else delete d.ig[who]; return d; }, '홈피 관리'); } catch (e) { fail(e); return; }
    toast('저장했습니다'); cySyncHomes(who); renderInsta();
  }
  function cyFit() {
    if (!cySR) return; var W = $('.cyw', cySR), H = $('.hompy', W), L = $('#igFeed'); if (!H || !L) return;
    H.style.zoom = '';
    var goth = W.classList.contains('theme-goth') && !HOMPY, pad = HOMPY ? 0 : 24, w = H.offsetWidth, h = H.offsetHeight;      // 화면에 꽉 차게 (따로 창은 겉 틀 안쪽만)
    var s = Math.min((L.clientWidth - pad) / w, (L.clientHeight - (goth ? 82 : pad)) / h, 1.05);      // 큰 화면에서 너무 커지지 않게
    if (isFinite(s) && s > 0) H.style.zoom = String(Math.round(s * 1000) / 1000);
    cyCover(W, s);
    var cp = $('.cornerpic:not(.c2)', W), dl = cp && cp.parentNode;        // 오른쪽 아래 별 그림: 창 끝까지 닿게 (수첩보다 창이 넓을 때 잘린 끝이 안 보이게)
    if (cp && dl) {
      cp.style.right = ''; cp.style.bottom = '';
      var z = H.getBoundingClientRect().width / (H.offsetWidth || 1) || 1, wr = W.getBoundingClientRect(), pr = dl.getBoundingClientRect();
      var gx = Math.max(0, (wr.right - pr.right) / z), gy = Math.max(0, (wr.bottom - pr.bottom) / z);
      if (gx > 0 || gy > 0) { cp.style.right = -(gx + 40) + 'px'; cp.style.bottom = -(gy + 40) + 'px'; }
    }
  }
  function cyCover(W, s) {        // 수첩 겉표지 (원래 스킨의 drawCover)
    var svg = $('.coversvg', W), dl = $('.dotline', W); if (!svg || !dl) return;
    var hp = $('.hompy', W); s = hp && hp.offsetWidth ? hp.getBoundingClientRect().width / hp.offsetWidth : (s || 1);      // 앱 전체 배율까지
    var r0 = function (el) { var b = el.getBoundingClientRect(); return { left: b.left / s, right: b.right / s, height: b.height / s }; };
    var D = r0(dl), L = r0($('.panel.left', W)), Rt = r0($('.panel.right', W));
    var Wd = Math.round(Rt.right - D.left + (L.left - D.left)), H = Math.round(D.height), sx = Math.round((L.right + Rt.left) / 2 - D.left);
    svg.setAttribute('width', Wd); svg.setAttribute('height', H); svg.setAttribute('viewBox', '0 0 ' + Wd + ' ' + H);
    var shape = function (o, Rr, r) {
      var x0 = -o, y0 = -o, x1 = Wd + o, y1 = H + o, Ro = Rr + o, ro = r + o, dy = Math.sqrt(ro * ro - r * r), yt = -o + (ro - dy), yb = H + o - (ro - dy);
      return 'M' + (x0 + Ro) + ',' + y0 + ' H' + (sx - r) + ' A' + ro + ',' + ro + ' 0 0 1 ' + sx + ',' + yt.toFixed(2) + ' A' + ro + ',' + ro + ' 0 0 1 ' + (sx + r) + ',' + y0
        + ' H' + (x1 - Ro) + ' A' + Ro + ',' + Ro + ' 0 0 1 ' + x1 + ',' + (y0 + Ro) + ' V' + (y1 - Ro) + ' A' + Ro + ',' + Ro + ' 0 0 1 ' + (x1 - Ro) + ',' + y1
        + ' H' + (sx + r) + ' A' + ro + ',' + ro + ' 0 0 1 ' + sx + ',' + yb.toFixed(2) + ' A' + ro + ',' + ro + ' 0 0 1 ' + (sx - r) + ',' + y1
        + ' H' + (x0 + Ro) + ' A' + Ro + ',' + Ro + ' 0 0 1 ' + x0 + ',' + (y1 - Ro) + ' V' + (y0 + Ro) + ' A' + Ro + ',' + Ro + ' 0 0 1 ' + (x0 + Ro) + ',' + y0 + ' Z';
    };
    svg.innerHTML = '<path d="' + shape(4, 14, 6) + '" fill="none" stroke="var(--cv-stitch)" stroke-width="1" stroke-dasharray="4 3"/><path d="' + shape(0, 14, 6) + '" fill="var(--cv)" stroke="var(--cv-line)" stroke-width="1"/>';
  }
  var cyWas = null;
  addEventListener('resize', function () { var on = cySkinOn(); if (curTab === 'vInsta' && (on || on !== cyWas)) renderInsta(); cyWas = on; });
  function renderInsta() {
    var L = $('#igFeed'); if (!L) return;
    var ppl = cyPeople(); if (String(cyS.who).indexOf('x:') === 0 && cyx.homes[cyS.who] && ppl.indexOf(cyS.who) < 0) ppl = ppl.concat([cyS.who]);        // 일촌 아닌 친구 앱 홈피도 구경은 됨 (파도타기)
    var who = ppl.indexOf(cyS.who) >= 0 ? cyS.who : 'me', isX = String(who).indexOf('x:') === 0; cyS.who = who;
    var shared = !isX || cyOn(), tabs = [['home', '홈']].concat(who === 'me' ? [['feed', '새 글']] : []).concat([['photo', '사진첩']]).concat(shared ? [['guest', '방명록']] : []);
    if (cySkinOn() && !isX) tabs.push(['admin', '관리']);
    if (!tabs.some(function (t) { return t[0] === cyS.tab; })) cyS.tab = 'home';
    var td = cyToday(who), inf = cyInfo(who), posts = cyPosts(who), title = inf.title || (cyNm(who) + '의 미니홈피');
    var tl = $('#vInsta .igttl'); if (tl) tl.textContent = igEra === 'now' ? 'Instagram' : '미니홈피';
    var tbl = document.querySelector('#tabs button[data-tab=vInsta] span'); if (tbl) tbl.textContent = igEra === 'now' ? '인스타' : '홈피';
    $('#vInsta').classList.toggle('ignow', igEra === 'now'); ignThemeSync();
    if (igEra === 'now') { cyNewBtn(); igNowRender(L); igActDot(); return; }
    var folders = posts.reduce(function (o, x) { if (x.folder && o.indexOf(x.folder) < 0) o.push(x.folder); return o; }, []);
    if (cyS.folder && folders.indexOf(cyS.folder) < 0) cyS.folder = '';
    cyNewBtn();
    if (cySkinOn()) { cySkin(L, { who: who, isX: isX, inf: inf, posts: posts, shared: shared, tabs: tabs, td: td, title: title, folders: folders, ppl: ppl }); igActDot(); return; }
    document.documentElement.classList.remove('cyskinon');
    var ilc = ppl.length - 1, fav = cyIlchon(who).length;
    var h = '<div class="cy cy2"><div class="c2t"></div>'
      + '<section class="c2c c2pf"><div class="c2top"><div class="av cyav" data-pid="' + esc(igAvPid(who)) + '"></div><div class="c2pi"><div class="c2td">TODAY <b>' + td.t + '</b> | ' + td.total.toLocaleString() + '</div>'
      + '<div class="cynm"><b class="c2nm"></b>' + (inf.sex ? '<span>' + (inf.sex === 'm' ? '♂' : '♀') + '</span>' : '') + (inf.birth ? '<span>' + esc(inf.birth) + '</span>' : '') + '</div><p class="cyintro"></p></div></div>'
      + '<div class="c2row">' + (shared ? '<button type="button" class="c2md"' + (who === 'me' ? ' data-cymood' : '') + '>Today is.. <b>' + esc(cyMood(who)) + '</b></button>' : '<span></span>') + '<span class="c2ilc"><button type="button" data-cyilc><em>일촌</em> ' + ilc + '</button></span></div>'
      + '<div class="c2row2"><label class="cysf"><select aria-label="파도타기">' + ppl.map(function (p) { var n = cyInfo(p).nick; return '<option value="' + esc(p) + '"' + (p === who ? ' selected' : '') + '>' + esc(cyNm(p) + (n ? ' (' + n + ')' : '')) + '</option>'; }).join('') + '<option value="__fr">일촌 관리</option>' + '</select><span>파도타기</span></label>' + (isX ? cyFrBtn(who.slice(2)) : (who !== 'me' ? '<button type="button" class="cyadm" data-igaskpost="' + esc(who) + '">새 글 받기</button>' : '') + '<button type="button" class="cyadm" data-cyedit>관리</button>') + '</div></section>'
      + '<nav class="cytab">' + tabs.map(function (t) { return '<button type="button" data-cytab="' + t[0] + '"' + (t[0] === cyS.tab ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') + '</nav>'
      + (cyS.tab === 'photo' && folders.length ? '<div class="cyfd">' + [''].concat(folders).map(function (f) { return '<button type="button" data-cyfold="' + esc(f) + '"' + (f === cyS.folder ? ' class="on"' : '') + '>' + esc(f || '전체') + '</button>'; }).join('') + '</div>' : '')
      + '<div class="c2body">' + (cyS.tab === 'home' || cyS.tab === 'feed' ? '' : '<section class="c2c">');
    if (cyS.tab === 'home') {
      var d0 = ymd(new Date()), gl = cyGuest(who);
      var news = posts.map(function (x) { return { k: cyKey(x.at, x.caption), html: '<button type="button" data-cyopen="' + esc(x.id) + '"><i>[사진첩]</i><span>' + esc(cyTitle(x)) + '</span><em>' + cyDate(x.at, x.caption).slice(5) + '</em></button>' }; })
        .concat(shared ? gl.map(function (g) { return { k: cyKey(g.at, g.text), html: '<button type="button" data-cytab="guest"><i>[방명록]</i><span>' + esc(g.hidden ? '비밀글입니다' : cyStrip(g.text).split('\n')[0]) + '</span><em>' + cyDate(g.at, g.text).slice(5) + '</em></button>' }; }) : [])
        .sort(function (a, b) { return b.k - a.k; }).slice(0, 4);
      var nNew = posts.filter(function (x) { return dayOf(x.at) === d0; }).length, gNew = gl.filter(function (g) { return dayOf(g.at) === d0; }).length;
      h += '<section class="c2c c2cnt"><button type="button" data-cytab="photo"><em>사진첩</em> <b>' + nNew + '</b>/' + posts.length + '</button>' + (shared ? '<button type="button" data-cytab="guest"><em>방명록</em> <b>' + gNew + '</b>/' + gl.length + '</button>' : '') + '</section>';
      h += '<section class="c2c"><h4 class="c2h">Updated news</h4><div class="cyls">' + (news.length ? news.map(function (n) { return n.html; }).join('') : '<div class="cye">아직 새 글이 없습니다</div>') + '</div></section>';
      if (cyRoomOf(who)) h += '<section class="c2c"><h4 class="c2h">Mini Room <span>' + esc(cyRoomOf(who).name) + '</span></h4><div class="c2room" id="room"></div></section>';
      if (who === 'me') {
        var nw = insta.posts.concat(ext.posts).filter(function (x) { return x.by !== 'me' && !x.story && x.era !== 'now'; }).map(extView).sort(function (a, b) { return tms(b.at) - tms(a.at); }).slice(0, 6);
        h += '<section class="c2c"><h4 class="c2h">일촌 새 글 <button type="button" class="cymore" data-cytab="feed">더 보기 ▸</button></h4><div class="cyls">' + (nw.length ? nw.map(function (x) { return '<button type="button" data-cyopen="' + esc(x.id) + '"><i>' + esc(cyNm(x.by)) + '</i><span>' + esc(cyTitle(x)) + '</span><em>' + cyDate(x.at, x.caption).slice(5) + '</em></button>'; }).join('') : '<div class="cye">새 글이 없습니다</div>') + '</div></section>';
      }
      if (shared) {
        var il = cyIlchon(who);
        h += '<section class="c2c"><h4 class="c2h">What Friends Say</h4>' + (who !== 'me' ? '<form class="cyil"><input class="cynk" placeholder="일촌명" maxlength="12"><input class="cyit0" placeholder="일촌평" maxlength="45" enterkeyhint="send"><button type="submit">확인</button></form>' : '')
          + '<div class="cyils">' + (il.length ? il.map(function (i) { return '<button type="button" class="cyi" data-cyil="' + esc(i.id) + '"><span class="cyit"></span><b>(' + esc((i.nick ? i.nick + ' ' : '') + cyNm(i.by)) + ')</b><em>' + cyDate(i.at, i.text) + '</em></button>'; }).join('') : '<div class="cye">아직 일촌평이 없습니다</div>') + '</div></section>';
      }
    } else if (cyS.tab === 'feed') {
      var fl = cyFeed();
      h += fl.length ? '<div class="c2feed">' + fl.map(cyFeedCard).join('') + '</div>' : '<section class="c2c"><div class="cye">일촌들 새 글이 없습니다</div></section>';
    } else if (cyS.tab === 'photo') {
      var shown = cyS.folder ? posts.filter(function (x) { return x.folder === cyS.folder; }) : posts;
      h += shown.length ? '<div class="c2feed">' + shown.map(cyFeedCard).join('') + '</div>' : '<div class="cye">아직 올린 사진이 없습니다</div>';
    } else {
      var gs = cyGuest(who), host = cyNm(who);
      h += '<div class="gbh"><b>방명록</b><span>' + gs.length + '</span></div>'
        + '<form class="cygw gbw"><textarea rows="1" maxlength="400" placeholder="방명록"></textarea><button type="submit">확인</button><label class="cysc"><input type="checkbox"> 비밀글</label></form>';
      h += gs.length ? gs.map(function (g, i) {
        var mine = g.by === 'me', canDel = mine || who === 'me' || (!isX && g.host !== 'me');
        return '<div class="cyg gbe" data-cyg="' + esc(g.id) + '" data-cywho="' + esc(g.by) + '"><div class="cygh"><span>NO.' + (gs.length - i) + '</span><b data-cywho="' + esc(g.by) + '">' + esc(cyNm(g.by)) + '</b>' + (g.secret ? '<i>비밀글</i>' : '') + '<em>' + cyDate(g.at, g.text) + '</em>'
          + (canDel && !g.hidden ? '<button type="button" class="gbic" data-cygedit="' + esc(g.id) + '" aria-label="수정"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button>' : '') + (canDel ? '<button type="button" class="gbic" data-cygdel="' + esc(g.id) + '" aria-label="삭제"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>' : '') + '</div>'
          + '<div class="cygb"><div class="av cyav" data-pid="' + esc(igAvPid(g.by)) + '" data-cywho="' + esc(g.by) + '"></div><div class="cygt"><p' + (g.hidden ? ' class="cysec"' : '') + '></p></div></div>'
          + (g.reply && g.reply.text ? '<div class="cygr"><b>ㄴ ' + esc(host) + '</b><span></span>' + (!isX ? '<button type="button" class="gbic" data-cygredit="' + esc(g.id) + '" aria-label="답글 수정"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button>' : '') + '</div>' : (who === 'me' && !mine && !g.hidden ? '<button type="button" class="cygrb" data-cygrep="' + esc(g.id) + '">답글</button>' : ''))
          + '</div>';
      }).join('') : '<div class="cye">아직 방명록이 없습니다</div>';
    }
    h += (cyS.tab === 'home' || cyS.tab === 'feed' ? '' : '</section>') + '</div></div>';
    var cvk = 'cy|' + who + '|' + cyS.tab + '|' + cyS.folder, csame = L.dataset.ignv === cvk, cst = L.scrollTop;        // 공감 · 댓글로 다시 그려도 보던 자리 그대로
    var csh = L.scrollHeight; L.innerHTML = h; L.dataset.ignv = cvk;
    if (csame) keepScroll(L, cst, csh);
    var cc2 = igCfg(who), root2 = $('.cy2', L);
    if (cyTheme(who) === 'goth' && !cc2.skin && !cc2.point) cc2 = Object.assign({}, cc2, { skin: '#1c171b', point: '#ff3f9a' });      // 채미소 스킨: 핫핑크가 기본
    if (cc2.point) { root2.style.setProperty('--acc', cc2.point); root2.style.setProperty('--mine', cc2.point); root2.style.setProperty('--tab', cc2.point); root2.style.setProperty('--pt', cc2.point); root2.style.setProperty('--mineInk', '#fff'); root2.style.setProperty('--tabInk', '#fff'); }
    L.style.background = cc2.skin || '';
    var dk = /^#[0-9a-f]{6}$/i.test(cc2.skin || '') && (function (h) { var r = parseInt(h.substr(1, 2), 16), g = parseInt(h.substr(3, 2), 16), b = parseInt(h.substr(5, 2), 16); return (r * 299 + g * 587 + b * 114) / 1000 < 110; })(cc2.skin);
    root2.classList.toggle('dark', !!dk);        // 바탕이 어두우면 위 제목 글씨 밝게
    $('.c2t', L).textContent = title; $('.c2nm', L).textContent = cyNm(who);
    var rm = $('#room', L); if (rm && window.CYROOM) try { window.CYROOM.show(rm, cyRoomOf(who).kind, cyLines(who), cyRoomPub(who)); } catch (e) { console.warn(e); }
    var ip = $('.cyintro', L); if (inf.intro) ip.textContent = inf.intro; else ip.remove();
    if (cyS.tab === 'photo') cyFillText(L, posts);
    if (cyS.tab === 'feed') cyFillText(L, cyFeed());
    if (cyS.tab === 'feed') L.classList.add('c2isfeed'); else L.classList.remove('c2isfeed');
    if (cyS.tab === 'home') cyIlchon(who).forEach(function (i) { var b = L.querySelector('[data-cyil="' + CSS.escape(i.id) + '"] .cyit'); if (b) b.textContent = cyStrip(i.text); });
    if (cyS.tab === 'guest') cyGuest(who).forEach(function (g) { var b = L.querySelector('[data-cyg="' + CSS.escape(g.id) + '"]'); if (!b) return; $('.cygt p', b).textContent = g.hidden ? '비밀글입니다' : cyStrip(g.text); var r = $('.cygr span', b); if (r) r.textContent = g.reply.text; });
    $('.cysf select', L).onchange = function () { haptic(); if (this.value === '__fr') { this.value = cyS.who; cyFrPage(); return; } cyGo(this.value, 'home'); };
    igFill(L); igActDot();
  }
  function cyAddComment(id, t, toId) {
    var c = { id: uid('c'), by: 'me', text: t.slice(0, 300), at: stamp() }; if (toId) c.to = toId;
    var pz = igFind(id);
    if (pz && pz.sbId) { (ext.cmts[pz.sbId] = ext.cmts[pz.sbId] || []).push({ id: SB.app + '_' + c.id, post_id: pz.sbId, who: sbWho('me'), text: c.text, at: c.at, to_id: c.to ? (String(c.to).indexOf('x:') === 0 ? String(c.to).slice(2) : SB.app + '_' + c.to) : null }); sbComment(pz.sbId, c).catch(fail); }
    if (pz && pz.ext) { renderInsta(); igPing(); return; }
    igSave(function (d) { var p = d.posts.filter(function (y) { return y.id === id; })[0]; if (p) (p.comments = p.comments || []).push(c); }, igPing);
  }
  function cyDelComment(id, cid0) {
    var pq = igFind(id);
    if (pq && pq.sbId) {
      if (cid0.indexOf('x:') === 0) { toast('친구 쪽 댓글은 지울 수 없습니다'); return; }
      ext.cmts[pq.sbId] = (ext.cmts[pq.sbId] || []).filter(function (c) { return c.id !== SB.app + '_' + cid0; });
      sb('ig_comments?id=eq.' + encodeURIComponent(SB.app + '_' + cid0), { method: 'DELETE' }).catch(fail);
      if (pq.ext) { renderInsta(); return; }
    }
    igSave(function (d) { var p = d.posts.filter(function (y) { return y.id === id; })[0]; if (p) p.comments = (p.comments || []).filter(function (y) { return y.id !== cid0; }); });
  }
  function cyMoodPick() {
    layer.className = 'layer mid'; layer.hidden = false;
    var cur = cyMood('me');
    layer.innerHTML = '<div class="box cymp"><h3>오늘의 기분</h3><div class="cymg">' + MOODS.map(function (m) { return '<button type="button"' + (m === cur ? ' class="on"' : '') + '>' + m + '</button>'; }).join('') + '</div>'
      + '<form class="cymw"><input maxlength="20" placeholder="직접 쓰기" enterkeyhint="done"><button type="submit">저장</button></form></div>';
    cyPaint($('.cymp', layer), 'me');
    if (MOODS.indexOf(cur) < 0) $('.cymw input', layer).value = cur;
    $('.cymw', layer).onsubmit = function (e) { e.preventDefault(); var v = $('.cymw input', layer).value.trim(); if (!v) return; closeLayer(); cySetMood(v.slice(0, 20)); };
    layer.onclick = function (e) {
      if (e.target === layer) { closeLayer(); return; }
      var b = e.target.closest('.cymg button'); if (!b) return; var m = b.textContent; closeLayer(); cySetMood(m);
    };
  }
  var CYPRE = [['앱 테마', '', '', '', 'app'], ['하늘', '#cfe0f5', '#2f5f9e'], ['물빛', '#dcebf5', '#2f6f99'], ['크림', '#fff3d6', '#930501'], ['민트', '#d6eee4', '#2e7d64'], ['풀잎', '#e6f2e8', '#3f8a55'], ['라일락', '#f0e6f7', '#7c6bb1'], ['겨자', '#f7f0d4', '#a07f1f'], ['모래', '#ece3d3', '#7a5a3a'], ['잿빛', '#ebebeb', '#444444'], ['와인', '#f5e3e4', '#8e1c24'], ['밤', '#23252b', '#c9a227'], ['핫핑크', '', '', '', 'goth', '#1c171b', '#ff3f9a']];
  function cyPresetHTML(c) {
    return '<div class="cypre">' + CYPRE.map(function (p, i) { var th = c.theme === 'goth' ? 'goth' : 'app', on = (c.skin || '') === p[1] && (c.point || '') === p[2] && (!p[4] || p[4] === th); return '<button type="button" data-pre="' + i + '"' + (on ? ' class="on"' : '') + '><i style="background:' + (p[5] || p[1] || 'var(--bg)') + '"><em style="background:' + (p[6] || p[2] || 'var(--acc)') + '"></em></i>' + p[0] + '</button>'; }).join('') + '</div>';
  }
  function cyPaint(el, who) {        // 홈피 위에 뜨는 창: 그 홈피 테마 색으로
    if (!el || igEra === 'now') return el;        // 인스타 화면은 앱 색 그대로
    var c = igCfg(who || cyS.who); if (cyTheme(who || cyS.who) === 'goth' && !c.point) c = Object.assign({}, c, { point: '#ff3f9a' });
    if (c.point) { ['--acc', '--mine', '--tab', '--pt'].forEach(function (k) { el.style.setProperty(k, c.point); }); el.style.setProperty('--mineInk', '#fff'); el.style.setProperty('--tabInk', '#fff'); el.style.setProperty('--accSoft', 'color-mix(in srgb,' + c.point + ' 12%,var(--card))'); }
    return el;
  }
  (function () {        // 홈피 화면에서 뜨는 창은 전부(확인 창 · 메뉴 · 글쓰기 · 알림 · 태그 고치기…) 그 홈피 테마 색으로
    var KS = ['--acc', '--mine', '--tab', '--pt', '--mineInk', '--tabInk', '--accSoft'];
    var paint = function (el) {
      if (!el || !el.style) return;
      if (curTab === 'vInsta') { if (!el.style.getPropertyValue('--acc')) cyPaint(el, cyS.who); }
      else if (el === layer) KS.forEach(function (k) { el.style.removeProperty(k); });
    };
    new MutationObserver(function () { if (layer.hidden) KS.forEach(function (k) { layer.style.removeProperty(k); }); else paint(layer); }).observe(layer, { attributes: true, attributeFilter: ['hidden', 'class'], childList: true });
    new MutationObserver(function (ms) { ms.forEach(function (m) { [].forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1 && n !== layer && n.id !== 'toast') paint(n); }); }); }).observe(document.body, { childList: true });
  })();
  function cyThemeSheet(who) {        // 홈피에서 바로 색 바꾸기
    var c = igCfg(who), box = midFull('테마'); cyPaint(box.parentNode, who);
    box.innerHTML = '<div class="cyts">' + cyPresetHTML(c) + '<div class="cycol"><label>바탕 <input type="color" id="tsSkin" value="' + esc(c.skin || '#95bbea') + '"></label><label>포인트 <input type="color" id="tsPoint" value="' + esc(c.point || '#930501') + '"></label></div></div>';
    async function save(skin, point, cover, theme) {
      try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.ig = d.ig || {}; var v = d.ig[who] = d.ig[who] || {}; if (skin) v.skin = skin; else delete v.skin; if (point) v.point = point; else delete v.point; if (cover !== undefined) { if (cover) v.cover = cover; else delete v.cover; } if (theme) { if (theme === 'app') delete v.theme; else v.theme = theme; } if (!Object.keys(v).length) delete d.ig[who]; return d; }, '홈피 테마'); } catch (e) { fail(e); return; }
      renderInsta(); cySyncHomes(who);
    }
    box.onclick = function (e) { var b = e.target.closest('[data-pre]'); if (!b) return; var p = CYPRE[+b.dataset.pre]; box.querySelectorAll('[data-pre]').forEach(function (x) { x.classList.toggle('on', x === b); }); $('#tsSkin', box).value = p[1] || '#95bbea'; $('#tsPoint', box).value = p[2] || '#930501'; save(p[1], p[2], p[3] || '', p[4] || ''); };
    box.onchange = function (e) { if (e.target.type !== 'color') return; box.querySelectorAll('[data-pre]').forEach(function (x) { x.classList.remove('on'); }); save($('#tsSkin', box).value, $('#tsPoint', box).value); };
  }
  function cyRoomDec(t) {        // 티스토리 '미니룸' 글 코드 (ROOM:...:END) → 배치
    var m = String(t || '').replace(/\s+/g, '').match(/ROOM:([A-Za-z0-9+/=_-]+):END/) || String(t || '').replace(/\s+/g, '').match(/^([A-Za-z0-9+/=]{20,})$/);
    if (!m) return null;
    try { var b = atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); var o = JSON.parse(new TextDecoder().decode(u)); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
  }
  function cyRoomPub(who) { var r = igCfg(who).room; return r ? cyRoomDec(r) : null; }
  function cyEdit(who) {
    var c = igCfg(who), inf = cyInfo(who), w = document.createElement('div'); w.className = 'igpe'; cyPaint(w, who);
    w.innerHTML = '<div class="igpet"><button type="button" class="ic" data-x aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><b>홈피 관리</b><button type="button" class="igpeok" data-ok>완료</button></div>'
      + '<div class="igpeav"><button type="button" class="igpeavb" aria-label="프사 바꾸기"><div class="av" data-pid="' + esc(igAvPid(who)) + '"></div><span>프사 바꾸기</span></button></div>'
      + '<label class="igpef"><span>이름</span><input id="igeName" maxlength="30"></label>'
      + '<label class="igpef"><span>홈피 제목</span><input id="igeTitle" maxlength="40"></label>'
      + '<label class="igpef"><span>소개</span><textarea id="igeIntro" rows="3" maxlength="200"></textarea></label>'
      + '<div class="igpef"><span>성별</span><div class="cysx">' + [['', '안 보이기'], ['m', '<svg viewBox="0 0 24 24" aria-label="남"><circle cx="10" cy="14" r="5.5"/><path d="M14 10l6-6M15 4h5v5"/></svg>'], ['f', '<svg viewBox="0 0 24 24" aria-label="여"><circle cx="12" cy="9" r="5.5"/><path d="M12 14.5V21M9 18h6"/></svg>']].map(function (o) { return '<button type="button" data-sx="' + o[0] + '"' + ((c.sex || '') === o[0] ? ' class="on"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div></div>'
      + '<label class="igpef"><span>스킨</span><select id="igeTh">' + [['app', '기본'], ['goth', '채미소']].concat(cyTheme(who) === 'basic' ? [['basic', '하늘색']] : []).map(function (o) { return '<option value="' + o[0] + '"' + (cyTheme(who) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>'
      + '<div class="igpef"><span>테마</span>' + cyPresetHTML(c) + '</div>'
      + '<div class="igpef"><span>홈피 색</span><div class="cycol"><label>바탕 <input type="color" id="igeSkin"></label><label>포인트 <input type="color" id="igePoint"></label><label>수첩 <input type="color" id="igeCover"></label><button type="button" data-colreset>기본</button></div></div>'
      + (who !== 'me' && String(who).indexOf('x:') !== 0 ? '<label class="igpef"><span>글 올리기</span><select id="igeFreq">' + [['', '성격대로'], ['often', '자주'], ['mid', '보통'], ['rare', '가끔']].map(function (o) { return '<option value="' + o[0] + '"' + ((c.freq || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' : '')
      + (cyRoomOf(who) ? '<label class="igpef"><span>미니미 대사</span><textarea id="igeLines" rows="4" maxlength="400" placeholder="한 줄에 하나씩"></textarea></label>' : '')
      + '<label class="igpef"><span>생일</span><input id="igeBirth" maxlength="12" placeholder="1981.12.25"></label>'
      + '<label class="igpef"><span>일촌명</span><input id="igeNick" maxlength="12"></label>'
      + '<label class="igpef"><span>주소</span><input id="igeId" maxlength="30" autocapitalize="off" autocorrect="off" spellcheck="false"></label>'
      + (who !== 'me' && String(who).indexOf('x:') !== 0 ? '<button type="button" class="igpeoff" data-off>미니홈피 숨기기</button>' : '');
    document.body.appendChild(w); igFill(w);
    $('#igeName', w).value = c.name || ''; $('#igeName', w).placeholder = pid0n(who); $('#igeTitle', w).value = c.title || ''; $('#igeTitle', w).placeholder = (c.name || pid0n(who)) + '의 미니홈피';
    $('#igeIntro', w).value = c.intro != null ? c.intro : ''; if ($('#igeLines', w)) $('#igeLines', w).value = c.lines || ''; if ($('#igeRoom', w)) $('#igeRoom', w).value = c.room || ''; $('#igeIntro', w).placeholder = inf.intro || ''; $('#igeBirth', w).value = c.birth || ''; $('#igeNick', w).value = c.nick || ''; $('#igeId', w).value = c.id || '';
    w.querySelectorAll('textarea').forEach(function (t) { t.style.overflow = 'hidden'; requestAnimationFrame(function () { grow(t); }); t.addEventListener('input', function () { grow(t); }); });      // 글 칸이 내용만큼 늘어나게
    $('.igpeavb', w).onclick = function () { cyPhotoPick(who, function () { var a = $('.igpeav .av', w); a.innerHTML = ''; igFill(w); }); };
    var sx = c.sex || '', thm = cyTheme(who), cs = { skin: c.skin || '', point: c.point || '', cover: c.cover || '' };
    $('#igeSkin', w).value = cs.skin || '#95bbea'; $('#igePoint', w).value = cs.point || '#930501'; $('#igeCover', w).value = cs.cover || '#e6e6e6'; $('#igeCover', w).oninput = function () { cs.cover = this.value; };
    $('#igeSkin', w).oninput = function () { cs.skin = this.value; }; $('#igePoint', w).oninput = function () { cs.point = this.value; };
    $('.cypre', w).onclick = function (e) { var b = e.target.closest('[data-pre]'); if (!b) return; var p = CYPRE[+b.dataset.pre]; cs = { skin: p[1], point: p[2], cover: p[3] || '' }; $('#igeCover', w).value = p[3] || '#e6e6e6'; if (p[4]) { thm = p[4]; $('#igeTh', w).value = p[4]; } $('#igeSkin', w).value = p[1] || '#95bbea'; $('#igePoint', w).value = p[2] || '#930501'; w.querySelectorAll('[data-pre]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
    $('[data-colreset]', w).onclick = function () { cs = { skin: '', point: '', cover: '' }; $('#igeSkin', w).value = '#95bbea'; $('#igePoint', w).value = '#930501'; $('#igeCover', w).value = '#e6e6e6'; toast('기본 색으로 돌립니다'); };
    $('#igeTh', w).onchange = function () { thm = this.value; };
    $('.cysx', w).onclick = function (e) { var b = e.target.closest('[data-sx]'); if (!b) return; sx = b.dataset.sx; w.querySelectorAll('[data-sx]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
    $('[data-x]', w).onclick = function () { w.remove(); };
    if ($('[data-off]', w)) $('[data-off]', w).onclick = async function () {        // 한 번 누르면 확인 버튼으로 바뀌고, 한 번 더 누르면 숨김
      var b = this;
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = cyNm(who) + ' 홈피 숨기기'; clearTimeout(b._t); b._t = setTimeout(function () { b.classList.remove('sure'); b.textContent = '미니홈피 숨기기'; }, 4000); return; }
      clearTimeout(b._t); b.disabled = true;
      try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.ig = d.ig || {}; d.ig[who] = d.ig[who] || {}; d.ig[who].off = true; return d; }, '홈피 숨기기'); } catch (e) { b.disabled = false; fail(e); return; }
      w.remove(); cyS.who = 'me'; cyS.tab = 'home'; renderInsta(); toast('숨겼습니다. 일촌 관리에서 다시 보이게 할 수 있습니다');
    };    $('[data-ok]', w).onclick = async function () {
      if ($('#igeRoom', w) && $('#igeRoom', w).value.trim() && !cyRoomDec($('#igeRoom', w).value)) { toast('미니룸 코드를 못 읽었습니다'); return; }
      var v = { name: $('#igeName', w).value.trim(), title: $('#igeTitle', w).value.trim(), intro: $('#igeIntro', w).value.trim(), sex: sx, birth: $('#igeBirth', w).value.trim(), nick: $('#igeNick', w).value.trim(), lines: $('#igeLines', w) ? $('#igeLines', w).value.trim() : (c.lines || ''), room: $('#igeRoom', w) ? $('#igeRoom', w).value.replace(/\s+/g, '') : (c.room || ''), freq: $('#igeFreq', w) ? $('#igeFreq', w).value : (c.freq || ''), theme: thm !== 'app' ? thm : '', skin: cs.skin, point: cs.point, cover: cs.cover, id: $('#igeId', w).value.trim().replace(/^@/, '').replace(/\s+/g, '_') };
      Object.keys(v).forEach(function (k) { if (!v[k]) delete v[k]; });
      try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.ig = d.ig || {}; if ((d.ig[who] || {}).off) v.off = true; if (Object.keys(v).length) d.ig[who] = v; else delete d.ig[who]; return d; }, '홈피 관리'); } catch (e) { fail(e); return; }
      w.remove(); renderInsta(); toast('저장했습니다'); cySyncHomes(who);
    };
  }
  function cyWhoMenu(who) {        // 이름 · 프사 누르면: 홈피 가기 / 프로필
    if (!who) return;
    var items = [{ label: '미니홈피 가기', run: function () { if (!layer.hidden) closeLayer(); cyGo(who, 'home'); } }];
    if (String(who).indexOf('x:') !== 0 && who !== 'me' && typeof openFriend === 'function') items.push({ label: '프로필 보기', run: function () { setTimeout(function () { openFriend(who); }, 60); } });
    if (String(who).indexOf('x:') !== 0 && who !== 'me') items.push({ label: '쪽지 보내기', run: function () { cyNote(who); } });
    menu(items);
  }
  function cyIlList(at) {        // 일촌 목록: 누른 자리에 말풍선으로
    var old = document.querySelector('.ilpop'); if (old) { old.remove(); return; }
    var ppl = cyPeople().filter(function (p) { return p !== 'me'; }), box = document.createElement('div'); box.className = 'ilpop'; cyPaint(box);
    box.innerHTML = '<div class="ilph">일촌 <b>' + ppl.length + '</b></div><div class="ilpl">' + (ppl.length ? ppl.map(function (p) { var n = cyInfo(p).nick; return '<button type="button" class="frr frrb" data-frgo="' + esc(p) + '"><div class="av" data-pid="' + esc(igAvPid(p)) + '"></div><div class="frn"><b>' + esc(cyNm(p)) + '</b>' + (n ? '<span>' + esc(n) + '</span>' : '') + '</div></button>'; }).join('') : '<div class="cye">아직 일촌이 없습니다</div>') + '</div>'
      + '<button type="button" class="ilpm" data-frmng>일촌 관리</button>';
    document.body.appendChild(box); igFill(box);
    var r = at && at.getBoundingClientRect ? at.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, bottom: innerHeight / 3, top: innerHeight / 3 }, bw = box.offsetWidth, bh = box.offsetHeight;
    var x = Math.max(8, Math.min(innerWidth - bw - 8, (r.left + r.right) / 2 - bw / 2)), y = r.bottom + 10, up = y + bh > innerHeight - 8;
    if (up) y = Math.max(8, r.top - bh - 10);
    box.style.left = x + 'px'; box.style.top = y + 'px'; box.classList.toggle('up', up);
    box.style.setProperty('--tx', Math.max(14, Math.min(bw - 14, (r.left + r.right) / 2 - x)) + 'px');
    var off = function (e) { if (box.contains(e.target) || (at && e.composedPath && e.composedPath().indexOf(at) >= 0)) return; close(); };
    function close() { box.remove(); document.removeEventListener('pointerdown', off, true); window.removeEventListener('resize', close); }
    setTimeout(function () { document.addEventListener('pointerdown', off, true); window.addEventListener('resize', close); }, 0);
    box.onclick = function (e) { var g = e.target.closest('[data-frgo]'); if (g) { close(); cyGo(g.dataset.frgo, 'home'); return; } if (e.target.closest('[data-frmng]')) { close(); cyFrPage(); } };
  }
  function cyPhotoPick(who, after) {        // 홈피에서 프사 바꾸기 (카톡 프사랑 같은 것)
    var fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*';
    fi.onchange = async function () {
      var f = fi.files[0]; if (!f) return; toast('프사를 바꾸는 중입니다');
      try {
        var up = await Core.uploadImage(f, 'profile'), key = fkey(who === 'me' ? roomMe('main') : who, 'photo');
        cfg = await Core.modifyJSON(CFG, {}, function (d) { set(d, key, up.path); return d; }, '프사');
        try { localStorage.removeItem('cherry_cyav_' + who); } catch (e) {}
      } catch (e) { fail(e); return; }
      toast('프사를 바꿨습니다'); if (after) after(); renderInsta(); cySyncHomes(who);
    };
    fi.click();
  }
  function cyView(src) { if (!src) return; var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = src; v.onclick = function () { v.remove(); }; document.body.appendChild(v); }
  function cyClick(e) {
    var ilb = e.target.closest('[data-cyilc]'); if (ilb) { cyIlList(ilb); return true; }
    var pf = e.target.closest('.c2pf .cyav'); if (pf) { var im = pf.querySelector('img'); if (im) cyView(im.src); return true; }
    var pp = e.target.closest('.photo[data-src]'); if (pp) { cyView(pp.dataset.src); return true; }
    var wh = e.target.closest('[data-cywho]'); if (wh && (wh.tagName !== 'DIV' || wh.classList.contains('av') || wh.classList.contains('mm'))) { cyWhoMenu(wh.dataset.cywho); return true; }
    var tb = e.target.closest('[data-cytab]'); if (tb) { cyGo(cyS.who, tb.dataset.cytab); return true; }
    var hm = e.target.closest('[data-cyhome]'); if (hm) { cyGo(hm.dataset.cyhome, 'home'); return true; }
    var fd = e.target.closest('[data-cyfold]'); if (fd) { cyS.folder = fd.dataset.cyfold; cyKeep(); renderInsta(); return true; }
    var op = e.target.closest('[data-cyopen]'); if (op) { igDetail(op.dataset.cyopen); return true; }
    if (e.target.closest('[data-cymood]')) { cyMoodPick(); return true; }
    if (e.target.closest('[data-cyedit]')) { cyEdit(cyS.who); return true; }
    if (e.target.closest('[data-cytheme]')) { cyThemeSheet(cyS.who); return true; }
    var cc = e.target.closest('[data-cyc]'); if (cc) {
      var pr = cc.dataset.cyc.split('|'), x = igFind(pr[0]); if (!x) return true; var c = (x.comments || []).filter(function (y) { return y.id === pr[1]; })[0]; if (!c) return true;
      var items = [];
      var mob = String(c.by).indexOf('mob:') === 0;
      if (c.by !== 'me' && !mob) items.push({ label: cyNm(c.by) + ' 미니홈피', run: function () { cyGo(c.by, 'home'); } });
      if (c.by !== 'me') items.push({ label: '답글', run: function () { var f = cyRoot().querySelector('form[data-cypost="' + CSS.escape(pr[0]) + '"]'); if (!f) return; cyTo[pr[0]] = c.id; var t = $('.cyto', f); t.hidden = false; t.textContent = cyNm(c.by) + '에게 답글'; $('input', f).focus(); } });
      if (!x.ext) items.push({ label: '수정', run: function () { setTimeout(async function () { var v = await editBox('댓글 수정', c.text || '', true); if (v == null || !v.trim()) return; igSave(function (d) { var p = d.posts.filter(function (y) { return y.id === pr[0]; })[0]; var cm = p && (p.comments || []).filter(function (y) { return y.id === c.id; })[0]; if (cm) { cm.text = v.trim().slice(0, 300); cm.edited = true; } }); }, 60); } });
      if (c.by === 'me' || x.by === 'me' || !x.ext || String(c.by).indexOf('x:') !== 0) items.push({ label: '삭제', del: true, run: function () { cyDelComment(pr[0], c.id); } });
      if (items.length) menu(items); return true;
    }
    var to = e.target.closest('.cyto'); if (to) { var f0 = to.closest('form'); delete cyTo[f0.dataset.cypost]; to.hidden = true; return true; }
    var ge = e.target.closest('[data-cygedit]'); if (ge) { cyGuestEdit(ge.dataset.cygedit); return true; }
    var gd = e.target.closest('[data-cygdel]'); if (gd) { var gid = gd.dataset.cygdel; ask('이 글을 지우시겠습니까?', '', '삭제', true).then(function (ok) { if (ok) cyGuestDel(gid); }); return true; }
    var gre = e.target.closest('[data-cygredit]'); if (gre) { var gid3 = gre.dataset.cygredit, g3 = cyAllGuest().filter(function (x) { return x.id === gid3; })[0]; editBox('답글 수정', (g3 && g3.reply && g3.reply.text) || '', true).then(function (v) { v = (v || '').trim(); if (v) cyGuestReply(gid3, v.slice(0, 300)); }); return true; }
    var gr = e.target.closest('[data-cygrep]'); if (gr) { var gid2 = gr.dataset.cygrep; editLine('답글', '').then(function (v) { v = (v || '').trim(); if (v) cyGuestReply(gid2, v.slice(0, 300)); }); return true; }
    var ic = e.target.closest('[data-cyil]'); if (ic) { var iid = ic.dataset.cyil, it = cyAllIl().filter(function (i) { return i.id === iid; })[0]; if (it && (it.by === 'me' || it.host === 'me')) menu([{ label: '삭제', del: true, run: function () { cyIlDel(iid); } }]); return true; }
    return false;
  }
  function cySubmit(e) {
    e.preventDefault(); var f = e.target, k = f.dataset.cyf || '';
    if (f.classList.contains('cyci') || k === 'ci') { var inp = $('input', f), t = inp.value.trim(); if (!t) return; inp.value = ''; var id = f.dataset.cypost, tid = cyTo[id]; delete cyTo[id]; cyAddComment(id, t, tid); return; }
    if (f.classList.contains('cyil') || k === 'il') { var i1 = $('.cyit0', f), t1 = i1.value.trim(); if (!t1) return; var nk = $('.cynk', f).value.trim(); i1.value = ''; cyIlAdd(cyS.who, nk, t1); return; }
    if (f.classList.contains('cygw') || k === 'gw') { var ta = $('textarea', f), t2 = ta.value.trim(); if (!t2) return; var sc = $('input[type=checkbox]', f).checked; ta.value = ''; cyGuestAdd(cyS.who, t2, sc); return; }
  }
  $('#igFeed').addEventListener('submit', cySubmit);
  $('#igFeed').addEventListener('contextmenu', function (e) { var g = e.target.closest('[data-cywho]'); if (g) { e.preventDefault(); cyWhoMenu(g.dataset.cywho); } });
  async function igSave(fn, then) {
    fn(insta); renderInsta();
    try { insta = await Core.modifyJSON(INSTA, { posts: [] }, function (d) { d.posts = d.posts || []; fn(d); return d; }, '미니홈피'); insta.posts = insta.posts || []; renderInsta(); } catch (e) { fail(e); return; }
    if (then) then();
  }
  var igAgain = false;
  function igPing() {        // 캐릭터들이 보고 반응하게. 도는 중에 또 부르면 버리지 않고 끝난 뒤 한 번 더
    if (igBusy) { igAgain = true; return; } igBusy = true;
    var old = insta.updated_at, done = function () { igBusy = false; if (igAgain) { igAgain = false; setTimeout(igPing, 800); } };
    var guard = setTimeout(function () { if (igBusy) done(); }, 240000);        // 끝났다는 답이 안 와도 4분 뒤엔 풀림
    Core.runAI('insta', { room: 'main', date: 'sync' }).then(function (r) { clearTimeout(guard); done(); if (r === 'success') Core.reloadUntilChanged(INSTA, { posts: [] }, old).then(function () { loadInsta(); }).catch(function () { loadInsta(); }); }).catch(function () { clearTimeout(guard); done(); });
  }
  function igFind(id) { var x = insta.posts.filter(function (y) { return y.id === id; })[0] || ext.posts.filter(function (y) { return y.id === id; })[0]; return x ? extView(x) : x; }
  var IGEMO = ['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂'];
  function igSheet(id) {
    var old = $('.igsl'); if (old) old.remove();
    var w = document.createElement('div'); w.className = 'igsl';
    w.innerHTML = '<div class="igcsh"><button type="button" class="igshg" aria-label="닫기"></button><h3>댓글</h3><div class="igshl"></div>'
      + '<div class="igemo">' + IGEMO.map(function (m) { return '<button type="button">' + m + '</button>'; }).join('') + '</div>'
      + '<form class="igcin"><div class="igto" hidden><span></span><button type="button" aria-label="답글 취소">×</button></div><div class="av" data-pid="me"></div><input placeholder="댓글 달기" enterkeyhint="send"><button type="submit">게시</button></form></div>';
    document.body.appendChild(w);
    var list = $('.igshl', w), form = $('.igcin', w), inp = $('input', form), to = $('.igto', form), toId = '';
    function draw() {
      var x = igFind(id); if (!x) { close(); return; }
      var cs = cyThread(x.comments);
      list.innerHTML = cs.length ? cs.map(function (c) {
        var hl = (c.likes || []).indexOf('me') >= 0, hn = (c.likes || []).length;
        return '<div class="igsc' + (c.to ? ' rep' : '') + '"><div class="av" data-pid="' + esc(igAvPid(c.by)) + '"></div><div><div class="igsct"><b>' + esc(igWho(c.by)) + '</b><span>' + igAgo(c.at) + '</span></div><p>' + esc(c.text) + '</p><div class="igcm">' + (hn ? '<span>좋아요 ' + hn + '개</span>' : '') + '<button type="button" data-igrep="' + esc(c.id) + '">답글</button><button type="button" data-igcdel="' + esc(c.id) + '">삭제</button></div></div>'
          + '<button type="button" class="igch' + (hl ? ' on' : '') + '" data-igclk="' + esc(c.id) + '" aria-label="좋아요"><svg viewBox="0 0 24 24"><path d="M12 20.3l-7.4-7.2a4.7 4.7 0 0 1 0-6.7 4.7 4.7 0 0 1 6.6 0l.8.8.8-.8a4.7 4.7 0 0 1 6.6 0 4.7 4.7 0 0 1 0 6.7z"/></svg></button></div>';
      }).join('') : '<div class="igshe">아직 댓글이 없습니다</div>';
      igFill(w);
    }
    function close() { w.classList.remove('in'); setTimeout(function () { w.remove(); }, 220); }
    w.addEventListener('click', function (e) {
      if (e.target === w || e.target.closest('.igshg')) { close(); return; }
      var ck = e.target.closest('[data-igclk]'); if (ck) { haptic(); var cid = ck.dataset.igclk, tg = function (d) { var p = d.posts.filter(function (y) { return y.id === id; })[0]; if (!p) return; var c = (p.comments || []).filter(function (y) { return y.id === cid; })[0]; if (!c) return; c.likes = c.likes || []; var i = c.likes.indexOf('me'); if (i >= 0) c.likes.splice(i, 1); else c.likes.push('me'); }; igSave(tg, draw); draw(); return; }
      var em = e.target.closest('.igemo button'); if (em) { inp.value += em.textContent; inp.focus(); return; }
      var r = e.target.closest('[data-igrep]'); if (r) { var c = (igFind(id).comments || []).filter(function (y) { return y.id === r.dataset.igrep; })[0]; toId = r.dataset.igrep; to.hidden = false; to.firstChild.textContent = igWho(c.by) + '에게 답글'; inp.focus(); return; }
      if (e.target.closest('.igto button')) { toId = ''; to.hidden = true; return; }
      var cd = e.target.closest('[data-igcdel]'); if (cd) {
        var pq = igFind(id), cid0 = cd.dataset.igcdel;
        if (pq && pq.sbId) {
          if (cid0.indexOf('x:') === 0) { toast('친구 쪽 댓글은 지울 수 없습니다'); return; }
          ext.cmts[pq.sbId] = (ext.cmts[pq.sbId] || []).filter(function (c) { return c.id !== SB.app + '_' + cid0; });
          sb('ig_comments?id=eq.' + encodeURIComponent(SB.app + '_' + cid0), { method: 'DELETE' }).catch(fail);
          if (pq.ext) { draw(); renderInsta(); return; }
        }
        igSave(function (d) { var p = d.posts.filter(function (y) { return y.id === id; })[0]; if (p) p.comments = (p.comments || []).filter(function (y) { return y.id !== cd.dataset.igcdel; }); }, draw); draw(); }
    });
    form.onsubmit = function (e) {
      e.preventDefault(); var t = inp.value.trim(); if (!t) return; inp.value = '';
      var c = { id: uid('c'), by: 'me', text: t.slice(0, 500), at: stamp() }; if (toId) c.to = toId; toId = ''; to.hidden = true;
      var pz = igFind(id);
      if (pz && pz.sbId) { (ext.cmts[pz.sbId] = ext.cmts[pz.sbId] || []).push({ id: SB.app + '_' + c.id, post_id: pz.sbId, who: sbWho('me'), text: c.text, at: c.at, to_id: c.to ? (String(c.to).indexOf('x:') === 0 ? String(c.to).slice(2) : SB.app + '_' + c.to) : null }); sbComment(pz.sbId, c).catch(fail); }
      if (pz && pz.ext) { draw(); renderInsta(); igPing(); return; }
      igSave(function (d) { var p = d.posts.filter(function (y) { return y.id === id; })[0]; if (p) (p.comments = p.comments || []).push(c); }, function () { draw(); if ($('.igdet')) igDetail(id, true); igPing(); });
      draw(); list.scrollTop = list.scrollHeight;
    };
    draw(); requestAnimationFrame(function () { w.classList.add('in'); });
  }
  function igFeedClick(e) {
    var lk = e.target.closest('[data-iglike]'); if (lk) { haptic(); var id = lk.dataset.iglike, px1 = igFind(id);
      if (px1 && px1.sbId) { var on1 = (px1.likes || []).indexOf('me') < 0; (ext.likes[px1.sbId] = ext.likes[px1.sbId] || []); if (on1) ext.likes[px1.sbId].push({ post_id: px1.sbId, who: sbWho('me') }); else ext.likes[px1.sbId] = ext.likes[px1.sbId].filter(function (l) { return l.who !== sbWho('me'); }); sbLike(px1.sbId, 'me', on1).catch(fail); }
      if (px1 && px1.ext) { renderInsta(); if ($('.igdet')) igDetail(id, true); return true; }
      igSave(function (d) { var p = d.posts.filter(function (y) { return y.id === id; })[0]; if (!p) return; p.likes = p.likes || []; var i = p.likes.indexOf('me'); if (i >= 0) p.likes.splice(i, 1); else p.likes.push('me'); }, function () { if ($('.igdet')) igDetail(id, true); }); return true; }
    var pf = e.target.closest('[data-igprof]'); if (pf) { igProfile(pf.dataset.igprof); return true; }
    var cp = e.target.closest('.igcap.cut'); if (cp) { cp.classList.remove('cut'); return true; }
    var cm = e.target.closest('[data-igcmt]'); if (cm) { igSheet(cm.dataset.igcmt); return true; }
    var op = e.target.closest('[data-igopen]'); if (op) { igDetail(op.dataset.igopen); return true; }
    var dl = e.target.closest('[data-igdel]'); if (dl) {
      var pid0 = dl.dataset.igdel, px = igFind(pid0), del = function () { ask('이 게시물을 지우시겠습니까?', '', '삭제', true).then(function (ok) { if (!ok) return; closeLayer(); igSave(function (d) { d.posts = d.posts.filter(function (y) { return y.id !== pid0; }); }); }); };
      var items = [];
      if (px && !px.ext) items.push({ label: '수정', run: function () { setTimeout(function () { igPostNew(px); }, 60); } });
      if (px && !px.ext && px.by !== 'me') items.push({ label: '글 다시 받기', run: function () { igRedo(pid0); } });
      if (px && px.img && (px.desc || px.nai)) items.push({ label: '다시 그리기', run: function () { redrawPost(px, false); } }, { label: '태그 고쳐서 그리기', run: function () { setTimeout(function () { redrawPost(px, true); }, 60); } });
        if (px && px.img && px.nai && (cfg.nai_styles || []).length) items.push({ label: '그림체 바꿔 그리기', run: function () { stMenu(px, redrawPost); } });
      if (px && px.by === 'me' && !px.ext) items.push({ label: '반응 다시 받기', run: function () { igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === pid0; })[0]; if (!y) return; delete y.handled; }, function () { toast('다시 보는 중입니다'); igPing(); }); } });
      if (px && !px.ext && px.img && px.desc) items.push({ label: '그림 빼기', run: function () { igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === pid0; })[0]; if (!y) return; delete y.img; delete y.drawing; y.noDraw = true; }, function () { if ($('.igdet')) igDetail(pid0, true); toast('그림을 뺐습니다'); }); } });
      else if (px && !px.ext && !px.img && px.desc && !px.drawing) items.push({ label: '그림 그리기', run: function () { igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === pid0; })[0]; if (!y) return; delete y.noDraw; delete y.drawn; delete y.nai; delete y.naiReq; y.drawing = true; }, function () { toast('그리는 중입니다'); Core.runAI('draw', { room: 'main', date: 'ig:' + pid0 }).then(function (res) { if (res !== 'success') toast('그림을 못 그렸습니다'); loadInsta(); }).catch(fail); }); } });
      if (px && sbSpace() && px.era !== 'now') items.push(px.sbId ? { label: '친구 공유 끄기', run: function () { igUnshare(pid0); } } : { label: '친구랑 공유', run: function () { igShare(pid0); } });
      items.push({ label: '삭제', del: true, run: function () { setTimeout(function () { if (px && px.sbId) igUnshare(pid0); del(); }, 60); } });
      menu(items); return true;
    }
    var pim = e.target.closest('.igph img'); if (pim && !pim.closest('.igp > .igph') && !pim.closest('button,[data-igopen],[data-ignopen],[data-igaid]')) {        // 홈피 글 사진: 누르면 크게
      var v0 = document.createElement('div'); v0.className = 'viewer'; v0.innerHTML = '<img alt="">'; v0.firstChild.src = pim.src; v0.onclick = function () { v0.remove(); }; document.body.appendChild(v0); try { viewerSwipe(v0); } catch (er) {} return true; }
    var dt = e.target.closest('.igp > .igph'); if (dt) {
      var now = Date.now(), pidL = dt.closest('.igp').dataset.igp;
      if (dt._t && now - dt._t < 320) { dt._t = 0; clearTimeout(dt._v); haptic(); var hb = document.createElement('i'); hb.className = 'igburst'; dt.appendChild(hb); setTimeout(function () { hb.remove(); }, 900);
        var px0 = igFind(pidL); if (px0 && (px0.likes || []).indexOf('me') < 0) igSave(function (d) { var p = d.posts.filter(function (y) { return y.id === pidL; })[0]; if (p) { p.likes = p.likes || []; if (p.likes.indexOf('me') < 0) p.likes.push('me'); } }, function () { if ($('.igdet')) igDetail(pidL, true); });
        return true; }
      dt._t = now;
      var im0 = e.target.closest('.igph img'); if (im0) { dt._v = setTimeout(function () { var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = im0.src; v.onclick = function () { v.remove(); }; document.body.appendChild(v); }, 330); }
      return true;
    }
    var ph = e.target.closest('.igph[data-igimg] img'); if (ph) { var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = ph.src; v.onclick = function () { v.remove(); }; document.body.appendChild(v); return true; }
    return false;
  }
  $('#igFeed').addEventListener('click', function (e) {
    if (igEra === 'now') { var nb = e.target.closest('[data-ignback]'); if (nb) { if (igN.list) igN.list = ''; else igN.who = ''; renderInsta(); return; } var ne = e.target.closest('[data-ignedit]'); if (ne) { ignEdit(ne.dataset.ignedit); return; }
      if (e.target.closest('[data-ignth]')) { ignThemePick(); return; }
      var dm0 = e.target.closest('[data-igdm]'); if (dm0) { var dx0 = igFind(dm0.dataset.igdm); if (dx0) editBox('메시지', '', true).then(function (t) { if (t && t.trim()) igDM(dx0, t); }); return; }
      var ar0 = e.target.closest('[data-ignarch]'); if (ar0) { igStory(ar0.dataset.ignarch, true); return; }
      var na = e.target.closest('[data-ignacct]'); if (na) { var ak = na.dataset.ignacct; haptic(); igN.who = ak; igN.list = ''; renderInsta(); Core.modifyJSON(CFG, {}, function (d) { if (ak === 'me') delete d.ign_cur; else d.ign_cur = ak.slice(3); return d; }, '인스타 프로필').then(function (d) { cfg = d; }).catch(fail); return; }
      var no = e.target.closest('[data-ignopen]'); if (no) { igN.list = no.dataset.ignopen; renderInsta(); return; } }
    else if (cyClick(e)) return;
    if (igFeedClick(e)) return;
    var sb = e.target.closest('[data-igstory]'); if (sb) { var who = sb.dataset.igstory, has = insta.posts.some(function (x) { return x.story && x.by === who && igLive(x); }); if (who === 'me' && !has) igCompose(true); else igStory(who); }
  });
  $('#igNew').onclick = function () { if (igEra === 'now' ? !!igN.who : (PC && cyHist.length)) { haptic(); cyBack(); return; } igCompose(false); };
  function cyNewBtn() {        // 위 왼쪽: 지나온 데가 있으면 뒤로, 아니면 사진 올리기
    var b = $('#igNew'); if (!b) return; var back = igEra === 'now' ? !!igN.who : PC && cyHist.length > 0;        // 폰은 뒤로가기 버튼 대신 밀어서
    b.setAttribute('aria-label', back ? '뒤로' : '사진 올리기');
    b.innerHTML = back ? '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
  }
  (function () {          // 폰: 왼쪽 가장자리에서 오른쪽으로 밀면 뒤로 (떠 있는 홈피 창은 닫기, 홈피는 전 화면으로)
    var sx = 0, sy = 0, dx = 0, on = false, locked = false, T = null, act = null;
    var OV = '.igpe,.igsn,.igsl';
    document.addEventListener('touchstart', function (e) {
      on = false; if (PC || e.touches.length !== 1 || !layer.hidden) return;
      var t = e.touches[0]; if (t.clientX > 40) return;
      var ovs = document.querySelectorAll(OV), ov = ovs[ovs.length - 1];
      if (ov) { T = ov; act = function () { var xb = ov.querySelector('[aria-label="닫기"],[aria-label="뒤로"],[data-x],[data-close]'); if (xb) xb.click(); else ov.remove(); }; }
      else if (curTab === 'vInsta' && !$('#vInsta').hidden && (igEra === 'now' ? !!igN.who : cyHist.length)) { T = $('#igFeed'); act = function () { haptic(); cyBack(); }; }
      else return;
      sx = t.clientX; sy = t.clientY; dx = 0; on = true; locked = false;
      document.addEventListener('touchmove', mv, { passive: false, capture: true });        // 밀기 시작했을 때만 붙임: 늘 붙여 두면 다른 밀기(답장 · 방 메뉴) 끝의 진동이 안 남
    }, { passive: true, capture: true });
    var mv = function (e) {
      if (!on) return;
      var t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
      if (!locked) { if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { on = false; return; } if (mx < 8) return; locked = true; T.style.transition = 'none'; }
      dx = Math.max(0, mx); e.preventDefault();
      T.style.transform = 'translateX(' + dx + 'px)';
    };
    var end = function () {
      document.removeEventListener('touchmove', mv, { capture: true });
      if (!on) return; on = false; if (!locked) return;
      var el = T, go = dx > Math.min(110, innerWidth * .28);
      el.style.transition = 'transform .18s ease-out';
      if (go) { el.style.transform = 'translateX(' + innerWidth + 'px)'; setTimeout(function () { el.style.transition = 'none'; el.style.transform = ''; act(); }, 170); }
      else el.style.transform = '';
    };
    document.addEventListener('touchend', end, true); document.addEventListener('touchcancel', end, true);
  })();
  function pullUp(F, fn) {          // 맨 아래에서 위로 끌면 새로고침 (채팅방)
    if (!F) return;
    var sy = 0, sx = 0, dy = 0, on = false, busy = false, P = F.parentNode, ind = document.createElement('div'); ind.className = 'igptr up'; ind.innerHTML = '<i></i>';
    if (getComputedStyle(P).position === 'static') P.style.position = 'relative';
    P.appendChild(ind);
    var atEnd = function () { return F.scrollHeight - F.scrollTop - F.clientHeight <= 2; };
    var clear = function () { ind.style.transform = ''; ind.style.opacity = ''; ind.classList.remove('ready'); };
    F.addEventListener('touchstart', function (e) { if (busy || e.touches.length !== 1 || !atEnd()) return; sy = e.touches[0].clientY; sx = e.touches[0].clientX; dy = 0; on = true; ind.style.bottom = Math.max(0, P.clientHeight - F.offsetTop - F.offsetHeight) + 'px'; }, { passive: true });
    F.addEventListener('touchmove', function (e) {
      if (!on) return;
      dy = sy - e.touches[0].clientY; var dx = Math.abs(e.touches[0].clientX - sx);
      if (dy < -8 || !atEnd() || (dy < 30 && dx > Math.max(dy, 10))) { on = false; clear(); return; }
      if (dy <= 0) { clear(); return; }
      ind.style.transition = 'none'; ind.style.transform = 'translate(-50%,' + -Math.min(70, dy * 0.45) + 'px)'; ind.style.opacity = String(Math.min(1, dy * 0.45 / 40)); ind.classList.toggle('ready', dy * 0.45 > 52);
    }, { passive: true });
    var end = async function () {
      if (!on) return; on = false; ind.style.transition = '';
      if (dy * 0.45 > 52) { busy = true; ind.style.transform = 'translate(-50%,-48px)'; ind.classList.add('spin'); haptic(); try { await fn(); } catch (e) {} setTimeout(function () { ind.classList.remove('spin'); clear(); busy = false; }, 350); }
      else clear();
    };
    F.addEventListener('touchend', end); F.addEventListener('touchcancel', end);
  }
  function pullRefresh(F, fn) {     // 맨 위에서 아래로 끌면 새로고침
    if (!F) return;
    var sy = 0, dy = 0, on = false, busy = false, ind = document.createElement('div'); ind.className = 'igptr'; ind.innerHTML = '<i></i>';
    F.parentNode.style.position = F.parentNode.style.position || 'relative';
    F.parentNode.insertBefore(ind, F);
    F.addEventListener('touchstart', function (e) { if (busy || F.scrollTop > 0 || e.touches.length !== 1) return; sy = e.touches[0].clientY; dy = 0; on = true; ind.style.top = F.offsetTop + 'px'; }, { passive: true });
    F.addEventListener('touchmove', function (e) { if (!on) return; dy = e.touches[0].clientY - sy; if (dy <= 0 || F.scrollTop > 0) { on = false; ind.style.transform = ''; ind.style.opacity = ''; return; } ind.style.transition = 'none'; ind.style.transform = 'translate(-50%,' + Math.min(70, dy * 0.45) + 'px)'; ind.style.opacity = String(Math.min(1, dy * 0.45 / 40)); ind.classList.toggle('ready', dy * 0.45 > 52); }, { passive: true });
    var end = async function () {
      if (!on) return; on = false; ind.style.transition = '';
      if (dy * 0.45 > 52) { busy = true; ind.style.transform = 'translate(-50%,48px)'; ind.classList.add('spin'); haptic(); try { await fn(); } catch (e) {} setTimeout(function () { ind.classList.remove('spin', 'ready'); ind.style.transform = ''; ind.style.opacity = ''; busy = false; }, 350); }
      else { ind.style.transform = ''; ind.style.opacity = ''; ind.classList.remove('ready'); }
    };
    F.addEventListener('touchend', end); F.addEventListener('touchcancel', end);
  }
  (function () {          // 피드 당겨서 새로고침
    var F = $('#igFeed');
    pullRefresh(F, function () { return loadInsta(); });
    var tt = $('#vInsta .igttl'); if (tt) tt.onclick = function () { if (igEra === 'now') { if (ignIsMe(igN.who) && !igN.list) { igN.who = ''; renderInsta(); } else igProfile(ignCur()); return; } if (cyS.who !== 'me') { cyGo('me', 'home'); return; } F.scrollTo({ top: 0, behavior: 'smooth' }); loadInsta(); };
  })();
  function igCompose(story) {
    if (story) { igStoryNew(); return; }
    igPostNew(); return;
    var file = null;
    layer.className = 'layer mid'; layer.hidden = false;
    layer.innerHTML = '<div class="box igcomp"><h3>' + (story ? '스토리' : '새 게시물') + '</h3><button type="button" class="igpick"><span>사진 고르기</span></button><input type="file" accept="image/*" hidden><textarea class="igdsc" rows="2" placeholder="사진 설명"></textarea><textarea class="igtx" rows="3" placeholder="' + (story ? '한마디' : '문구') + '"></textarea><div class="acts"><button class="btn" type="button" data-x>취소</button><button class="btn pri" type="button" data-ok>올리기</button></div></div>';
    var bx = layer.querySelector('.igcomp'), fi = bx.querySelector('input[type=file]'), pk = bx.querySelector('.igpick');
    pk.onclick = function () { fi.click(); };
    fi.onchange = function () { file = fi.files[0] || null; if (file) { pk.innerHTML = '<img alt="">'; pk.firstChild.src = URL.createObjectURL(file); bx.querySelector('.igdsc').hidden = true; } };
    bx.querySelector('[data-x]').onclick = closeLayer;
    bx.querySelector('[data-ok]').onclick = async function () {
      var dsc = bx.querySelector('.igdsc').value.trim(), tx = bx.querySelector('.igtx').value.trim();
      if (!file && !dsc) { toast('사진이나 설명을 넣어 주세요'); return; }
      var b = this; b.disabled = true; b.textContent = '올리는 중';
      var post = { id: uid('g'), by: 'me', at: stamp(), caption: tx.slice(0, 1000), likes: [], comments: [] };
      if (story) post.story = true;
      try { if (file) { var up = await Core.uploadImage(file, 'insta'); post.img = up.path; igImg[up.path] = up.url; } else post.desc = dsc.slice(0, 300); }
      catch (e) { fail(e); b.disabled = false; b.textContent = '올리기'; return; }
      closeLayer(); igSave(function (d) { d.posts.push(post); }, story ? null : igPing);
    };
    layer.onclick = function (e) { if (e.target === layer) closeLayer(); };
  }
  function igPostNew(ed) {
    var file = null, keepImg = ed && ed.img ? ed.img : '', w = document.createElement('div'); w.className = 'igsn igpn';
    var X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', B = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
    w.innerHTML = '<div class="igpn1"><div class="igsnt"><button type="button" class="igsnx" data-close aria-label="닫기">' + X + '</button><b>사진 올리기</b><button type="button" class="igpnn" data-next>다음</button></div>'
      + '<div class="igsnb"><button type="button" class="igsnp"><svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.4" r="3.4"/></svg></button><textarea class="igsnd" rows="3" placeholder="사진 설명"></textarea></div></div>'
      + '<div class="igpn2" hidden><div class="igsnt"><button type="button" class="igsnx" data-back aria-label="뒤로">' + B + '</button><b>사진 올리기</b><i></i></div>'
      + '<div class="igpnv"></div><input class="igpnti" maxlength="40" placeholder="제목"><input class="igpnti igpnfd" maxlength="16" placeholder="폴더"><textarea class="igpnc" rows="5" placeholder="내용"></textarea>' + (cfg.nai_on && !ed ? '<button type="button" class="plsh igdrw" aria-pressed="true"><span>설명을 그림으로 그리기</span><i></i></button>' : '') + (sbSpace() && !ed && igEra !== 'now' ? '<button type="button" class="plsh igshr" aria-pressed="false"><span>친구랑 공유</span><i></i></button>' : '') + '<div class="igpnf"><button type="button" class="igpngo">올리기</button></div></div>'
      + '<input type="file" accept="image/*" hidden>';
    cyPaint(w, 'me'); document.body.appendChild(w);      // 홈피 테마 색으로
    var fi = $('input[type=file]', w), pk = $('.igsnp', w), body = $('.igsnb', w), s1 = $('.igpn1', w), s2 = $('.igpn2', w);
    if (ed) {
      w.querySelectorAll('.igsnt b').forEach(function (b) { b.textContent = '사진 수정'; });
      $('.igpngo', w).textContent = '완료'; $('.igpnc', w).value = ed.caption || ''; $('.igpnti', w).value = ed.title || ''; $('.igpnfd', w).value = ed.folder || ''; $('.igsnd', w).value = ed.desc || '';
      if (keepImg) { body.classList.add('has'); pk.innerHTML = '<img alt="">'; var u0 = igImg[keepImg]; if (u0) pk.firstChild.src = u0; else Core.imageURL(keepImg).then(function (u) { if (u && pk.firstChild) pk.firstChild.src = u; }); }
    }
    var close = function () { w.remove(); };
    pk.onclick = function () { fi.click(); };
    fi.onchange = function () { file = fi.files[0] || null; if (!file) return; keepImg = ''; body.classList.add('has'); var im = document.createElement('img'); im.alt = ''; im.src = URL.createObjectURL(file); pk.innerHTML = ''; pk.appendChild(im); };
    w.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) { close(); return; }
      if (e.target.closest('[data-back]')) { s2.hidden = true; s1.hidden = false; return; }
      var dwb = e.target.closest('.igdrw'); if (dwb) { dwb.setAttribute('aria-pressed', dwb.getAttribute('aria-pressed') !== 'true'); return; }
      var shb = e.target.closest('.igshr'); if (shb) { shb.setAttribute('aria-pressed', shb.getAttribute('aria-pressed') !== 'true'); return; }
      if (e.target.closest('[data-next]')) {
        var dsc = $('.igsnd', w).value.trim();
        if (!file && !dsc && !keepImg) { pk.click(); return; }
        var v = $('.igpnv', w); v.innerHTML = ''; var dw0 = $('.igdrw', w); if (dw0) dw0.hidden = !!(file || keepImg);      // 사진을 골랐으면 그림 그리기 칸 숨김
        if (file || keepImg) { var im = document.createElement('img'); im.alt = ''; im.src = file ? URL.createObjectURL(file) : (pk.querySelector('img') || {}).src || ''; v.appendChild(im); }
        else { var d = document.createElement('div'); d.className = 'igpnt'; d.textContent = dsc; v.appendChild(d); }
        s1.hidden = true; s2.hidden = false; return;
      }
    });
    $('.igpngo', w).onclick = async function () {
      if (w.classList.contains('busy')) return; w.classList.add('busy');
      var dsc = $('.igsnd', w).value.trim(), tx = $('.igpnc', w).value.trim(), ti = $('.igpnti', w).value.trim(), fdr = $('.igpnfd', w).value.trim();
      var post = { id: uid('g'), by: 'me', at: stamp(), caption: tx.slice(0, 1000), likes: [], comments: [] }; if (ti) post.title = ti.slice(0, 40); if (fdr) post.folder = fdr.slice(0, 16); if (!ed && igEra === 'now') { post.era = 'now'; delete post.title; delete post.folder; if (ignCur() !== 'me') post.acct = ignCur().slice(3); }
      try { if (file) { var up = await Core.uploadImage(file, 'insta'); post.img = up.path; igImg[up.path] = up.url; } else if (keepImg) post.img = keepImg; else { post.desc = dsc.slice(0, 300); if (w.querySelector('.igdrw[aria-pressed=false]')) post.noDraw = true; } }      // 그림 안 그리고 설명 글만
      catch (e) { fail(e); w.classList.remove('busy'); return; }
      close();
      if (ed) {
        var redraw = !post.img && post.desc !== ed.desc;
        igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === ed.id; })[0]; if (!y) return; y.caption = post.caption; if (post.title) y.title = post.title; else delete y.title; if (post.folder) y.folder = post.folder; else delete y.folder; if (post.img) { y.img = post.img; delete y.desc; } else { delete y.img; y.desc = post.desc; if (redraw || ed.img) delete y.drawn; } }, function () { if ($('.igdet')) igDetail(ed.id, true); if (!post.img) igPing(); });
        return;
      }
      var shr0 = w.querySelector('.igshr[aria-pressed=true]');
      igSave(function (d) { d.posts.push(post); }, function () { igPing(); if (shr0) igShare(post.id); });
    };
  }
  function igStoryNew() {
    var file = null, w = document.createElement('div'); w.className = 'igsn';
    w.innerHTML = '<div class="igsnt"><button type="button" class="igsnx" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button><b>스토리에 추가</b><i></i></div>'
      + '<div class="igsnb"><button type="button" class="igsnp"><svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.4" r="3.4"/></svg></button><textarea class="igsnd" rows="3" placeholder="사진 설명"></textarea>'
      + '<input class="igsnc" placeholder="캡션 추가" maxlength="200"></div>'
      + '<div class="igsnf"><button type="button" class="igsnme" data-go><div class="av" data-pid="' + esc(ignCur()) + '"></div><span>내 스토리</span></button><button type="button" class="igsngo" data-go aria-label="올리기"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button></div>'
      + '<input type="file" accept="image/*" hidden>';
    document.body.appendChild(w); igFill(w);
    var fi = $('input[type=file]', w), pk = $('.igsnp', w), body = $('.igsnb', w);
    var close = function () { w.remove(); };
    $('.igsnx', w).onclick = close;
    pk.onclick = function () { fi.click(); };
    fi.onchange = function () { file = fi.files[0] || null; if (!file) return; body.classList.add('has'); var im = document.createElement('img'); im.alt = ''; im.src = URL.createObjectURL(file); pk.innerHTML = ''; pk.appendChild(im); };
    w.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = async function () {
      var dsc = $('.igsnd', w).value.trim(), tx = $('.igsnc', w).value.trim();
      if (!file && !dsc) { pk.click(); return; }
      if (w.classList.contains('busy')) return; w.classList.add('busy');
      var post = { id: uid('g'), by: 'me', at: stamp(), caption: tx, likes: [], comments: [], story: true }; if (ignCur() !== 'me') post.acct = ignCur().slice(3);
      try { if (file) { var up = await Core.uploadImage(file, 'insta'); post.img = up.path; igImg[up.path] = up.url; } else post.desc = dsc.slice(0, 300); }
      catch (e) { fail(e); w.classList.remove('busy'); return; }
      var shr1 = w.querySelector('.igshr[aria-pressed=true]');
      close(); igSave(function (d) { d.posts.push(post); }, function () { igPing(); if (shr1) igShare(post.id); });
    }; });
    var sh1 = w.querySelector('.igshr'); if (sh1) sh1.onclick = function () { sh1.setAttribute('aria-pressed', sh1.getAttribute('aria-pressed') !== 'true'); };
  }
  function igArch(acct) {        // 지난 스토리 (24시간 지난 것): 그 계정 것만, 최근 것부터
    var base = ignIsMe(acct) ? 'me' : acct;
    return insta.posts.filter(function (x) { return x.story && x.by === base && !igLive(x) && (base !== 'me' || ignDp(x) === acct); }).sort(function (a, b) { return tms(b.at) - tms(a.at); });
  }
  function igStory(who, arch, startId) {
    var list = arch ? igArch(who) : insta.posts.concat(ext.posts).filter(function (x) { return x.story && x.by === who && igLive(x); }); if (!list.length) return;
    if (arch) who = ignIsMe(who) ? 'me' : who;
    var i = 0, v = document.createElement('div'); v.className = 'viewer igsv'; document.body.appendChild(v);
    if (startId) list.forEach(function (y, k) { if (y.id === startId) i = k; });
    var draw = function () {
      var x = list[i];
      v.innerHTML = '<div class="igsbar">' + list.map(function (_, k) { return '<i' + (k <= i ? ' class="on"' : '') + '></i>'; }).join('') + '</div><div class="igsh"><div class="av" data-pid="' + esc(igAvPid(who === 'me' && list[i] ? ignDp(list[i]) : who)) + '"></div><b>' + esc(igWho(who === 'me' && list[i] ? ignDp(list[i]) : who)) + '</b><span>' + igAgo(x.at) + '</span>' + (who === 'me' && !arch ? '<button type="button" class="igsadd">추가</button>' : '') + '<button type="button" class="igsdel igsmore" aria-label="더 보기">수정</button></div>' + igPhoto(x) + (x.caption ? '<div class="igstx">' + esc(x.caption) + '</div>' : '')
        + (igCanDM(x) ? '<form class="igsdm"><input maxlength="1000" placeholder="메시지" autocomplete="off" enterkeyhint="send"><button type="submit" aria-label="보내기"><svg viewBox="0 0 24 24"><path d="M21 3.5L10.5 14M21 3.5l-6.6 17-3.9-6.5L4 10.1z"/></svg></button></form>' : '')
        + (who === 'me' && (x.likes || []).length ? '<div class="igslk"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-9.6A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.4C19 15.6 12 20 12 20z"/></svg>' + esc((x.likes || []).map(function (q) { return igWho(q); }).join(', ')) + '</div>' : '');
      igFill(v);
      var fm = v.querySelector('.igsdm'); if (fm) fm.onsubmit = function (e) { e.preventDefault(); var t = fm.querySelector('input').value.trim(); if (!t) return; v.remove(); igDM(x, t); };
    };
    draw();
    (function () {        // 아래로 쓸면 닫기
      var y0 = 0, x0 = 0, dy = 0, drag = 0, on = 0;
      v.addEventListener('touchstart', function (e) { on = e.touches.length === 1; drag = 0; dy = 0; y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; }, { passive: true });
      v.addEventListener('touchmove', function (e) {
        if (!on) return; dy = e.touches[0].clientY - y0; var dx = e.touches[0].clientX - x0;
        if (!drag) { if (dy > 12 && dy > Math.abs(dx) * 1.3) drag = 1; else { if (Math.abs(dx) > 14 || dy < -12) on = 0; return; } }
        if (e.cancelable) e.preventDefault();
        v.style.transition = 'none'; v.style.transform = 'translateY(' + Math.max(0, dy) + 'px)'; v.style.opacity = String(Math.max(.3, 1 - dy / 500));
      }, { passive: false });
      var end = function () {
        if (!drag) return; drag = 0; on = 0;
        v.style.transition = 'transform .2s,opacity .2s';
        if (dy > 90) { v.style.transform = 'translateY(100%)'; v.style.opacity = '0'; setTimeout(function () { v.remove(); }, 200); }
        else { v.style.transform = ''; v.style.opacity = ''; }
      };
      v.addEventListener('touchend', end); v.addEventListener('touchcancel', end);
    })();
    v.onclick = function (e) { if (e.target.closest('.igsdm')) return; if (e.target.closest('.igsdel')) {        // 스토리 고치기: 그림 다시 · 태그 · 글 · 삭제
        var x = list[i], id = x.id, items = []; v.remove();
        if (x.img && (x.desc || x.nai)) items.push({ label: '다시 그리기', run: function () { redrawPost(x, false); } }, { label: '태그 고쳐서 그리기', run: function () { setTimeout(function () { redrawPost(x, true); }, 60); } });
        if (x && x.img && x.nai && (cfg.nai_styles || []).length) items.push({ label: '그림체 바꿔 그리기', run: function () { stMenu(x, redrawPost); } });
        if (!x.ext && x.img && x.desc) items.push({ label: '그림 빼기', run: function () { igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === id; })[0]; if (!y) return; delete y.img; delete y.drawing; y.noDraw = true; }, function () { toast('그림을 뺐습니다'); }); } });
        if (!x.img && x.desc) items.push({ label: '그림 그리기', run: function () { igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === id; })[0]; if (!y) return; delete y.noDraw; delete y.drawn; delete y.nai; delete y.naiReq; y.drawing = true; }, function () { toast('그리는 중입니다'); Core.runAI('draw', { room: 'main', date: 'ig:' + id }).then(function (res) { if (res !== 'success') toast('그림을 못 그렸습니다'); loadInsta(); }).catch(fail); }); } });
        if (x.by !== 'me') items.push({ label: '글 다시 받기', run: function () { igRedo(id); } });
        if (x.by === 'me') items.push({ label: '반응 다시 받기', run: function () { igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === id; })[0]; if (!y) return; delete y.handled; y.likes = (y.likes || []).filter(function (q) { return q === 'me'; }); }, function () { toast('다시 보는 중입니다'); igPing(); }); } });
        items.push({ label: '글 수정', run: function () { setTimeout(async function () { var t = await editBox('스토리 글', x.caption || '', true); if (t == null) return; igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === id; })[0]; if (y) y.caption = t.trim().slice(0, 300); }); }, 60); } });
        items.push({ label: '삭제', del: true, run: function () { igSave(function (d) { d.posts = d.posts.filter(function (y) { return y.id !== id; }); }); toast('지웠습니다'); } });
        menu(items); return; }
      if (e.target.closest('.igsadd')) { v.remove(); igCompose(true); return; } if (e.clientX < innerWidth / 3 && i > 0) { i--; draw(); } else if (i < list.length - 1) { i++; draw(); } else v.remove(); };
  }

  // ------------------------------------------------------------ 내 일정 · 루틴 · 할 일 (캐릭터도 앎)
  var PLAN = 'data/plan.json', plan = { items: [] }, WDN = '일월화수목금토';
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  var planProf = 'me'; try { planProf = localStorage.getItem('cherry_plprof') || 'me'; } catch (e) {}
  function planProfs() { return ['me'].concat(Object.keys(cfg.personas || {}).filter(function (k) { return !(cfg.personas[k] || {}).removed; }).map(function (k) { return 'me:' + k; })); }
  function planMine(x) { var ps = planProfs(), p = ps.indexOf(planProf) >= 0 ? planProf : 'me'; return (x.prof && ps.indexOf(x.prof) >= 0 ? x.prof : 'me') === p; }
  function ptimes(x) { return x.times && x.times.length ? x.times : (x.time ? [{ s: x.time }] : []); }
  function ptLabel(x) { return ptimes(x).map(function (t) { return t.s + (t.e ? '~' + t.e : ''); }).join(', '); }
  function planOn(x, d) {
    var t = ymd(d), wd = (d.getDay() + 6) % 7, today = ymd(new Date());
    if (x.kind === 'routine') return routineOn(x, d);
    if (x.kind === 'anniv') return (x.date || '').slice(-5) === t.slice(5);
    if (x.kind === 'event') return x.date === t;
    if (x.date) return x.date === t || (t === today && x.date < t && !x.done);
    return t === today && (!x.done || x.doneAt === t);
  }
  function routineOn(x, d) {        // rep: daily · weekly(every 1|2, days) · monthly(mday)
    var wd = (d.getDay() + 6) % 7, rep = x.rep || (x.days && x.days.length && x.days.length < 7 ? 'weekly' : 'daily');
    if (x.from && ymd(d) < x.from) return false;
    if (rep === 'daily') return true;
    if (rep === 'monthly') { var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return d.getDate() === Math.min(x.mday || 1, last); }
    if ((x.days || []).indexOf(wd) < 0) return false;
    if ((x.every || 1) === 2) { var a = new Date((x.from || '2026-01-05') + 'T00:00:00'); a.setDate(a.getDate() - ((a.getDay() + 6) % 7)); var wk = Math.floor((d - a) / 6048e5); return wk % 2 === 0; }
    return true;
  }
  function routineLabel(x) {
    var rep = x.rep || (x.days && x.days.length && x.days.length < 7 ? 'weekly' : 'daily');
    if (rep === 'daily') return '매일';
    if (rep === 'monthly') return '매달 ' + (x.mday || 1) + '일';
    return ((x.every || 1) === 2 ? '격주 ' : '매주 ') + (x.days || []).slice().sort().map(function (i) { return '월화수목금토일'[i]; }).join('');
  }
  function planSort(a, b) { var x = (ptimes(a)[0] || {}).s || '99', y = (ptimes(b)[0] || {}).s || '99'; return x < y ? -1 : x > y ? 1 : 0; }
  function planDay(d) { return plan.items.filter(function (x) { return planMine(x) && planOn(x, d); }).sort(planSort); }
  function planToday() { return planDay(new Date()); }
  function planDone(x) { return x.kind === 'todo' || !x.kind ? !!x.done : !!(x.doneOn || {})[ymd(new Date())]; }
  function annivRow(x) { var p = (x.date || '').split('-'); return '<button type="button" class="plr" data-pled="' + esc(x.id) + '"><span>' + esc(x.title) + '</span><small>매년 ' + (+p[1]) + '월 ' + (+p[2]) + '일' + (x.share ? ' · 공유' : '') + '</small></button>'; }
  function planChips() {
    var ps = planProfs(); if (ps.length < 2) return '';
    return '<div class="plpf">' + ps.map(function (p) { return '<button type="button" data-plpf="' + esc(p) + '" aria-pressed="' + (planMine({ prof: p })) + '">' + esc(pname(p)) + '</button>'; }).join('') + '</div>';
  }
  var CALI = '<svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></svg>';
  function planCard() {
    var d = new Date(), list = planToday();
    return '<div class="plan"><div class="plh"><b>오늘</b><span>' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WDN[d.getDay()] + ')</span><button type="button" class="ic" id="plAll" aria-label="캘린더">' + CALI + '</button><button type="button" class="ic" id="plAdd" aria-label="추가"><svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg></button></div>'
      + planChips() + list.map(planRow).join('') + '</div>';
  }
  function planRow(x) {
    var on = planDone(x), tag = x.kind === 'anniv' ? '기념일' : x.kind === 'routine' ? '루틴' : (x.date && x.date !== ymd(new Date()) ? x.date.slice(5).replace('-', '/') : ''), tl = ptLabel(x);
    return '<div class="pli' + (on ? ' done' : '') + '"><button type="button" class="pck" data-plck="' + esc(x.id) + '" aria-label="완료">' + (on ? '<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9"/></svg>' : '') + '</button><button type="button" class="plt" data-pled="' + esc(x.id) + '"><span>' + esc(x.title) + '</span><small>' + (tl ? '<i>' + esc(tl) + '</i>' : '') + tag + (x.share ? '<em>공유</em>' : '') + '</small></button></div>';
  }
  function routineRow(x) {
    var ds = routineLabel(x), tl = ptLabel(x);
    return '<button type="button" class="plr" data-pled="' + esc(x.id) + '"><span>' + esc(x.title) + '</span><small>' + ds + (tl ? ' · ' + esc(tl) : '') + (x.share ? ' · 공유' : '') + '</small></button>';
  }
  var planHook = null;
  async function savePlan(fn) {
    fn(plan); renderFriends(); if (planHook) planHook();
    try { plan = await Core.modifyJSON(PLAN, { items: [] }, function (d) { d.items = d.items || []; fn(d); return d; }, '일정'); plan.items = plan.items || []; } catch (e) { fail(e); }
  }
  function planToggle(id) {
    var t = ymd(new Date());
    savePlan(function (d) { var x = d.items.filter(function (y) { return y.id === id; })[0]; if (!x) return;
      if (x.kind === 'routine' || x.kind === 'event' || x.kind === 'anniv') { x.doneOn = x.doneOn || {}; if (x.doneOn[t]) delete x.doneOn[t]; else x.doneOn[t] = true; Object.keys(x.doneOn).sort().slice(0, -60).forEach(function (k) { delete x.doneOn[k]; }); }
      else { x.done = !x.done; if (x.done) x.doneAt = t; else delete x.doneAt; } });
  }
  function planSetProf(p) { planProf = p; try { localStorage.setItem('cherry_plprof', p); } catch (e) {} renderFriends(); if (planHook) planHook(); }
  // routine: 루틴 고정, date: 그 날짜로
  function planEdit(id, opt) {
    opt = opt || {};
    var x = id ? plan.items.filter(function (y) { return y.id === id; })[0] : null;
    var k = x && (x.kind === 'routine' || x.kind === 'anniv') ? x.kind : (x ? 'todo' : (opt.routine ? 'routine' : opt.anniv ? 'anniv' : 'todo')), share = x ? !!x.share : k === 'anniv', days = (x && x.days) || [], ts = x ? ptimes(x).slice() : [];
    if (!ts.length) ts = [{ s: '', e: '' }];
    var rep = x && x.kind === 'routine' ? (x.rep === 'weekly' && x.every === 2 ? 'biweekly' : (x.rep || (days.length && days.length < 7 ? 'weekly' : 'daily'))) : 'weekly';
    if (!x && opt.routine) days = [(new Date().getDay() + 6) % 7];
    var prof = (x && x.prof) || (planMine({ prof: planProf }) ? planProf : 'me'), ps = planProfs();
    var ov = document.createElement('div'); ov.className = 'layer mid pov';
    var trow = function (t) { return '<div class="pltr"><input type="time" class="pts" value="' + esc(t.s || '') + '"><span>~</span><input type="time" class="pte" value="' + esc(t.e || '') + '"><button type="button" class="ptx" aria-label="빼기"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button></div>'; };
    ov.innerHTML = '<div class="box pled"><h3>' + (k === 'routine' ? (x ? '루틴 고치기' : '루틴 추가') : k === 'anniv' ? (x ? '기념일 고치기' : '기념일 추가') : (x ? '고치기' : '추가')) + '</h3>'
      + '<input class="plin" id="plTitle" value="' + esc(x ? x.title : '') + '">'
      + (k === 'routine' ? '<div class="seg" id="plRep">' + [['weekly', '매주'], ['biweekly', '격주'], ['monthly', '매달'], ['daily', '매일']].map(function (o) { return '<button type="button" data-r="' + o[0] + '" aria-pressed="' + (rep === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>'
        + '<div class="pldays" id="plDays"' + (rep === 'weekly' || rep === 'biweekly' ? '' : ' hidden') + '>' + '월화수목금토일'.split('').map(function (c, i) { return '<button type="button" data-d="' + i + '" aria-pressed="' + (days.indexOf(i) >= 0) + '">' + c + '</button>'; }).join('') + '</div>'
        + '<label class="plmd" id="plMd"' + (rep === 'monthly' ? '' : ' hidden') + '>매달<input type="number" id="plMday" min="1" max="31" inputmode="numeric" value="' + ((x && x.mday) || new Date().getDate()) + '">일</label>'
        : '<div class="plrow"><label>날짜' + (k === 'anniv' ? ' (매년)' : '') + '<input type="date" id="plDate" value="' + esc((x && x.date) || opt.date || '') + '"></label></div>')
      + '<div class="plts"' + (k === 'anniv' ? ' hidden' : '') + '><label>시간</label><div id="plTimes">' + ts.map(trow).join('') + '</div><button type="button" class="ptadd" id="plTAdd">+ 시간 추가</button></div>'
      + '<button type="button" class="plsh" id="plShare" aria-pressed="' + share + '"><span>캐릭터한테 알려주기</span><i></i></button>'
      + (ps.length > 1 ? '<div class="seg" id="plProf">' + ps.map(function (p) { return '<button type="button" data-p="' + esc(p) + '" aria-pressed="' + (p === prof) + '">' + esc(pname(p)) + '</button>'; }).join('') + '</div>' : '')
      + '<div class="acts">' + (x ? '<button class="btn del" type="button" id="plDel">삭제</button>' : '') + '<button class="btn" type="button" id="plNo">취소</button><button class="btn pri" type="button" id="plOk">저장</button></div></div>';
    document.body.appendChild(ov);
    var close = function () { ov.remove(); };
    var q = function (sel) { return ov.querySelector(sel); };
    ov.onclick = function (e) {
      if (e.target === ov || e.target.closest('#plNo')) { close(); return; }
      var kb = e.target.closest('#plKind [data-k]'); if (kb) { k = kb.dataset.k; ov.querySelectorAll('#plKind button').forEach(function (y) { y.setAttribute('aria-pressed', y === kb); }); return; }
      var pb = e.target.closest('#plProf [data-p]'); if (pb) { prof = pb.dataset.p; ov.querySelectorAll('#plProf button').forEach(function (y) { y.setAttribute('aria-pressed', y === pb); }); return; }
      var rb = e.target.closest('#plRep [data-r]'); if (rb) { rep = rb.dataset.r; ov.querySelectorAll('#plRep button').forEach(function (y) { y.setAttribute('aria-pressed', y === rb); }); q('#plDays').hidden = !(rep === 'weekly' || rep === 'biweekly'); q('#plMd').hidden = rep !== 'monthly'; return; }
      var sb = e.target.closest('#plShare'); if (sb) { share = !share; sb.setAttribute('aria-pressed', share); return; }
      var db = e.target.closest('#plDays [data-d]'); if (db) { db.setAttribute('aria-pressed', db.getAttribute('aria-pressed') !== 'true'); return; }
      if (e.target.closest('#plTAdd')) { q('#plTimes').insertAdjacentHTML('beforeend', trow({})); return; }
      var tx = e.target.closest('.ptx'); if (tx) { var r = tx.closest('.pltr'); if (q('#plTimes').children.length > 1) r.remove(); else r.querySelectorAll('input').forEach(function (i) { i.value = ''; }); return; }
      if (e.target.closest('#plDel')) { close(); savePlan(function (d) { d.items = d.items.filter(function (y) { return y.id !== id; }); }); return; }
      if (e.target.closest('#plOk')) {
        var t = q('#plTitle').value.trim(); if (!t) { q('#plTitle').focus(); return; }
        if (k === 'anniv' && !q('#plDate').value) { toast('날짜를 골라 주세요'); return; }
        var times = [].slice.call(ov.querySelectorAll('.pltr')).map(function (r) { var s1 = r.querySelector('.pts').value, e1 = r.querySelector('.pte').value; return s1 ? (e1 ? { s: s1, e: e1 } : { s: s1 }) : null; }).filter(Boolean).sort(function (a, b) { return a.s < b.s ? -1 : 1; });
        var dsel = k === 'routine' ? [].slice.call(ov.querySelectorAll('#plDays [aria-pressed=true]')).map(function (b) { return +b.dataset.d; }) : [];
        if (k === 'routine' && (rep === 'weekly' || rep === 'biweekly') && !dsel.length) { toast('요일을 골라 주세요'); return; }
        var v = { title: t.slice(0, 80), kind: k, date: k === 'routine' ? '' : q('#plDate').value, times: times, days: dsel, prof: prof, share: share };
        if (k === 'routine') { v.rep = rep === 'biweekly' ? 'weekly' : rep; v.every = rep === 'biweekly' ? 2 : 1; v.mday = rep === 'monthly' ? Math.max(1, Math.min(31, +q('#plMday').value || 1)) : 0; v.from = (x && x.from) || ymd(new Date()); }
        close();
        savePlan(function (d) { var y = id && d.items.filter(function (z) { return z.id === id; })[0]; if (y) { delete y.time; if (y.kind === 'event' && v.kind === 'todo') { y.done = !!(y.doneOn || {})[ymd(new Date())]; delete y.doneOn; } Object.assign(y, v); } else d.items.push(Object.assign({ id: uid('p') }, v)); });
      }
    };
    if (!x) setTimeout(function () { q('#plTitle').focus(); }, 60);
  }
  function planAll() {
    var box = full('캘린더'), cur = new Date(), sel = new Date();
    cur.setDate(1);
    var draw = function () {
      var y = cur.getFullYear(), m = cur.getMonth(), first = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate(), today = ymd(new Date());
      var g = '';
      for (var i = 0; i < first; i++) g += '<i></i>';
      for (var dd = 1; dd <= n; dd++) {
        var dt = new Date(y, m, dd), key = ymd(dt), has = plan.items.some(function (x) { return planMine(x) && x.kind !== 'routine' && planOn(x, dt); }), an = plan.items.some(function (x) { return planMine(x) && x.kind === 'anniv' && planOn(x, dt); });
        g += '<button type="button" data-cd="' + key + '" class="' + (key === today ? 'td ' : '') + (key === ymd(sel) ? 'sel' : '') + (an ? ' an' : '') + '">' + dd + (has ? '<b></b>' : '') + '</button>';
      }
      var list = planDay(sel), rts = plan.items.filter(function (x) { return planMine(x) && x.kind === 'routine'; }).sort(planSort);
      box.innerHTML = '<div class="pcal">' + planChips()
        + '<div class="pcm"><button type="button" class="ic" data-cm="-1"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><b>' + y + '년 ' + (m + 1) + '월</b><button type="button" class="ic" data-cm="1"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>'
        + '<div class="pcw">' + '월화수목금토일'.split('').map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</div><div class="pcg">' + g + '</div></div>'
        + '<div class="plan plall"><div class="plh"><b>' + (sel.getMonth() + 1) + '월 ' + sel.getDate() + '일 (' + WDN[sel.getDay()] + ')</b><span></span><button type="button" class="ic" data-cadd aria-label="추가"><svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg></button></div>' + list.map(planRow).join('') + '</div>'
        + '<div class="plan plall"><div class="plh"><b>기념일</b><span></span><button type="button" class="ic" data-aadd aria-label="기념일 추가"><svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg></button></div>' + plan.items.filter(function (x) { return planMine(x) && x.kind === 'anniv'; }).sort(function (a, b) { return (a.date || '').slice(-5) < (b.date || '').slice(-5) ? -1 : 1; }).map(annivRow).join('') + '</div>'
        + '<div class="plan plall"><div class="plh"><b>루틴</b><span></span><button type="button" class="ic" data-radd aria-label="루틴 추가"><svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg></button></div>' + rts.map(routineRow).join('') + '</div>';
    };
    planHook = function () { if (box.isConnected) draw(); else planHook = null; };
    box.onclick = function (e) {
      var pf = e.target.closest('[data-plpf]'); if (pf) { planSetProf(pf.dataset.plpf); return; }
      var cm = e.target.closest('[data-cm]'); if (cm) { cur.setMonth(cur.getMonth() + (+cm.dataset.cm)); draw(); return; }
      var cd = e.target.closest('[data-cd]'); if (cd) { var p = cd.dataset.cd.split('-'); sel = new Date(+p[0], +p[1] - 1, +p[2]); draw(); return; }
      if (e.target.closest('[data-cadd]')) { planEdit(null, { date: ymd(sel) }); return; }
      if (e.target.closest('[data-radd]')) { planEdit(null, { routine: true }); return; }
      if (e.target.closest('[data-aadd]')) { planEdit(null, { anniv: true, date: ymd(sel) }); return; }
      var c = e.target.closest('[data-plck]'); if (c) { haptic(); planToggle(c.dataset.plck); return; }
      var ed = e.target.closest('[data-pled]'); if (ed) planEdit(ed.dataset.pled);
    };
    draw();
  }
  var fHidOpen = false;
  async function toggleHide(pid) {
    try {
      cfg = await Core.modifyJSON(CFG, {}, function (d) { d.friend_hide = d.friend_hide || {}; if (d.friend_hide[pid]) delete d.friend_hide[pid]; else { d.friend_hide[pid] = true; if (d.friend_fav) delete d.friend_fav[pid]; } return d; }, '친구 숨기기');
      renderFriends(); renderRooms(); haptic(); toast((cfg.friend_hide || {})[pid] ? '숨겼습니다' : '다시 보입니다');
    } catch (e) { fail(e); }
  }
  function renderFriends() {
    var L = $('#friendList'); if (!L) return;
    var ids = byName(friendIds()), un = C('user_name');
    var h = '<button class="frow me-row" type="button" data-friend="me"><div class="av big" data-pid="me"></div><div class="ft"><b>' + esc(un) + '</b>' + (cfg.user_status ? '<span>' + esc(cfg.user_status) + '</span>' : '') + '</div></button>'
      + '';
    var mps = Object.keys(cfg.personas || {}).filter(function (k) { return !(cfg.personas[k] || {}).removed; });
    h += '<div class="fsub mph">멀티프로필 ' + mps.length + '<button type="button" class="ic" id="mpAdd" aria-label="멀티프로필 추가"><svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg></button></div>'
      + mps.map(function (k) { var pid = 'me:' + k; return '<button class="frow" type="button" data-friend="' + esc(pid) + '"><div class="av" data-pid="' + esc(pid) + '"></div><div class="ft"><b>' + esc(pname(pid)) + '</b>' + (pstatus(pid) ? '<span>' + esc(pstatus(pid)) + '</span>' : '') + '</div></button>'; }).join('');
    var row = function (pid) { return '<button class="frow" type="button" data-friend="' + esc(pid) + '"><div class="av" data-pid="' + esc(pid) + '"></div><div class="ft"><b>' + esc(pname(pid)) + '</b>' + (pstatus(pid) ? '<span>' + esc(pstatus(pid)) + '</span>' : '') + '</div></button>'; };
    var hd = cfg.friend_hide || {}, hids = ids.filter(function (pid) { return hd[pid]; }); ids = ids.filter(function (pid) { return !hd[pid]; });
    var fv = cfg.friend_fav || {}, favs = ids.filter(function (pid) { return fv[pid]; });
    if (favs.length) h += '<div class="fsub">즐겨찾기 ' + favs.length + '</div>' + favs.map(row).join('');
    h += '<div class="fsub">친구 ' + ids.length + '</div>' + ids.map(row).join('');
    L.innerHTML = h;
    L.querySelectorAll('.av[data-pid]').forEach(function (el) { avatarHTML(el, el.dataset.pid); });
  }
  var fPress = null, fLong = false;
  $('#friendList').addEventListener('click', function (e) {
    if (e.target.closest('#plAdd')) { planEdit(null); return; } if (e.target.closest('#plAll')) { planAll(); return; }
    var ppf = e.target.closest('[data-plpf]'); if (ppf) { planSetProf(ppf.dataset.plpf); return; }
    var pc = e.target.closest('[data-plck]'); if (pc) { haptic(); planToggle(pc.dataset.plck); return; }
    var pe = e.target.closest('[data-pled]'); if (pe) { planEdit(pe.dataset.pled); return; }
    if (e.target.closest('#fHidT')) { fHidOpen = !fHidOpen; renderFriends(); return; }
    if (e.target.closest('#mpAdd')) { editFriend(null, true); return; } var b = e.target.closest('[data-friend]'); if (!b) return; if (fLong) { fLong = false; return; } openFriend(b.dataset.friend); });
  $('#friendList').addEventListener('pointerdown', function (e) {
    var b = e.target.closest('[data-friend]'); if (!b) return; fLong = false; if (PC) return; b.classList.add('pressing');
    fPress = setTimeout(function () { fPress = null; fLong = true; b.classList.remove('pressing'); haptic(); friendMenu(b.dataset.friend, b); }, 450);
  });
  ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(function (ev) { $('#friendList').addEventListener(ev, function (e) { if (ev === 'pointermove' && Math.abs(e.movementY || 0) < 4) return; clearTimeout(fPress); fPress = null; $('#friendList').querySelectorAll('.pressing').forEach(function (x) { x.classList.remove('pressing'); }); }); });
  $('#friendList').addEventListener('contextmenu', function (e) { var b = e.target.closest('[data-friend]'); if (b) { e.preventDefault(); clearTimeout(fPress); fLong = true; b.classList.remove('pressing'); friendMenu(b.dataset.friend, b); } });
  async function toggleFav(pid) {
    try {
      cfg = await Core.modifyJSON(CFG, {}, function (d) { d.friend_fav = d.friend_fav || {}; if (d.friend_fav[pid]) delete d.friend_fav[pid]; else d.friend_fav[pid] = true; return d; }, '즐겨찾기');
      renderFriends(); haptic(); toast((cfg.friend_fav || {})[pid] ? '즐겨찾기 했습니다' : '즐겨찾기 뺐습니다');
      var st = $('.fprof .pstar'); if (st) st.classList.toggle('on', !!(cfg.friend_fav || {})[pid]);
    } catch (e) { fail(e); }
  }
  function friendMenu(pid, el) {
    var items = [];
    if (!isMe(pid)) items.push({ label: '1:1 채팅', icon: 'chat', run: function () { openRoom(pid); } });
    items.push({ label: '프로필', icon: 'user', run: function () { openFriend(pid); } });
    items.push({ label: '프로필 편집', icon: 'edit', run: function () { editFriend(pid); } });
    var hid = !!(cfg.friend_hide || {})[pid];
    if (!isMe(pid) && !hid) items.push({ label: (cfg.friend_fav || {})[pid] ? '즐겨찾기 해제' : '즐겨찾기', icon: 'star', run: function () { toggleFav(pid); } });
    if (!isMe(pid)) items.push({ label: hid ? '숨김 해제' : '숨기기', icon: 'user', run: function () { toggleHide(pid); } });
    popMenu(el, items);
  }
  $('#fAdd').onclick = function () { editFriend(null); };
  var MEKEY = { real: 'user_real', name: 'user_name', photo: 'user_photo', status: 'user_status', character: 'prompt.user', cover: 'user_cover', look: 'user_look', lookx: 'user_lookx', wear: 'user_wear' };
  function pcover(pid) { var pp = persona(pid); if (pp) return pp.cover; return pid === 'me' ? cfg.user_cover : pid === 'main' ? cfg.ai_cover : (people()[pid] || {}).cover; }
  function fkey(pid, k) { if (pid === 'me') return MEKEY[k]; if (String(pid).indexOf('me:') === 0) return 'personas.' + pid.slice(3) + '.' + ({ character: 'info' }[k] || k); return pid === 'main' ? ({ name: 'ai_name', photo: 'ai_photo', status: 'status', nick: 'ai_nick', look: 'nai_look', lookx: 'nai_lookx', wear: 'nai_wear', cover: 'ai_cover', pick: 'nai_pick_main', mtn: 'mt_name', mtr: 'mt_rule', mts: 'mt_sync', mti: 'mt_info', mtk: 'mt_skin' }[k] || 'prompt.' + k) : 'people.' + pid + '.' + ({ name: 'ai_name', photo: 'ai_photo', status: 'status', nick: 'nick', look: 'nai_look', lookx: 'nai_lookx', wear: 'nai_wear', cover: 'cover', world: 'world', pick: 'nai_pick', mtn: 'mt_name', mtr: 'mt_rule', mts: 'mt_sync', mti: 'mt_info', mtk: 'mt_skin' }[k] || 'prompt.' + k); }
  function swipeDown(el, scroller, onClose) {
    var sy = 0, sx = 0, dy = 0, t0 = 0, on = false, dir = '';
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      if (e.touches[0].clientX < 36) return;            // 왼쪽 끝은 뒤로가기 몫
      if (scroller && scroller.scrollTop > 0) return;
      sy = e.touches[0].clientY; sx = e.touches[0].clientX; dy = 0; t0 = Date.now(); on = true; dir = ''; el.style.transition = 'none';
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (!on) return; dy = e.touches[0].clientY - sy;
      if (!dir) { var ddx = Math.abs(e.touches[0].clientX - sx); if (ddx < 6 && Math.abs(dy) < 6) return; dir = ddx > Math.abs(dy) ? 'x' : 'y'; }
      if (dir === 'x') { on = false; return; }
      if (dy <= 0) {
        if (scroller && scroller.scrollHeight > scroller.clientHeight + 2) { on = false; el.style.transform = ''; return; }      // 넘치는 메뉴는 위로 밀면 스크롤
        if (!el.classList.contains('sheet')) { el.style.transform = ''; return; }        // 스크롤되는 화면은 그냥 스크롤
        if (e.cancelable) e.preventDefault();
        el.style.transform = 'translateY(' + (-Math.pow(-dy, 0.7)) + 'px)'; return;     // 위로는 고무줄처럼 조금만
      }
      if (e.cancelable) e.preventDefault();
      el.style.transform = 'translateY(' + dy + 'px)';
      layer.style.backgroundColor = 'rgba(0,0,0,' + Math.max(0, .38 - dy / 900) + ')';
    }, { passive: false });
    var end = function () {
      if (!on) return; on = false;
      var done = dy > 110 || (dy > 30 && dy / Math.max(1, Date.now() - t0) > 0.5);
      el.style.transition = done ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'transform .38s cubic-bezier(.2,1.4,.4,1)';
      if (done) { el.style.transform = 'translateY(100%)'; setTimeout(function () { layer.style.backgroundColor = ''; onClose(); }, 200); }
      else { el.style.transform = ''; layer.style.backgroundColor = ''; }
    };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }
  // 프사 자르기: 끌어서 옮기고, 두 손가락이나 막대로 확대. 정사각형으로 잘라서 돌려줌
  function cropPic(file) {
    return new Promise(function (res) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var cv = document.createElement('div'); cv.className = 'cropper';
        cv.innerHTML = '<div class="crhead"><button type="button" class="crx">취소</button><b>프사 자르기</b><button type="button" class="crok">완료</button></div>'
          + '<div class="crstage"><img alt=""><div class="crmask"></div></div><input type="range" class="crzoom" min="1" max="4" step="0.01" value="1">';
        document.body.appendChild(cv);
        var st = cv.querySelector('.crstage'), im = cv.querySelector('img'), zr = cv.querySelector('.crzoom'); im.src = url;
        var box = 0, base = 1, z = 1, x = 0, y = 0;
        function fit() { var r = st.getBoundingClientRect(); box = Math.min(r.width, r.height) * 0.86; base = box / Math.min(img.width, img.height); clamp(); draw(); }
        function clamp() { var w = img.width * base * z, h = img.height * base * z, mx = Math.max(0, (w - box) / 2), my = Math.max(0, (h - box) / 2); x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y)); }
        function draw() { im.style.width = img.width * base * z + 'px'; im.style.height = img.height * base * z + 'px'; im.style.transform = 'translate(-50%,-50%) translate(' + x + 'px,' + y + 'px)'; st.style.setProperty('--box', box + 'px'); }
        var pts = {}, last = null, pinch = null;
        st.addEventListener('pointerdown', function (e) { st.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY }; last = null; pinch = null; });
        st.addEventListener('pointermove', function (e) {
          if (!pts[e.pointerId]) return; pts[e.pointerId] = { x: e.clientX, y: e.clientY };
          var ids = Object.keys(pts);
          if (ids.length >= 2) {
            var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch) { z = Math.max(1, Math.min(4, pinch.z * d / pinch.d)); zr.value = z; }
            else pinch = { d: d, z: z };
          } else {
            if (last) { x += e.clientX - last.x; y += e.clientY - last.y; }
            last = { x: e.clientX, y: e.clientY };
          }
          clamp(); draw();
        });
        ['pointerup', 'pointercancel'].forEach(function (ev) { st.addEventListener(ev, function (e) { delete pts[e.pointerId]; last = null; pinch = null; }); });
        zr.oninput = function () { z = +zr.value; clamp(); draw(); };
        var done = function (out) { cv.remove(); URL.revokeObjectURL(url); res(out); };
        cv.querySelector('.crx').onclick = function () { done(null); };
        cv.querySelector('.crok').onclick = function () {
          var k = 1 / (base * z), sw = box * k, sx = img.width / 2 - (box / 2 + x) * k, sy = img.height / 2 - (box / 2 + y) * k;
          var c = document.createElement('canvas'), O = Math.min(720, Math.round(sw)); c.width = c.height = Math.max(64, O);
          c.getContext('2d').drawImage(img, sx, sy, sw, sw, 0, 0, c.width, c.height);
          c.toBlob(function (b) { done(b); }, 'image/jpeg', 0.9);
        };
        requestAnimationFrame(fit);
      };
      img.onerror = function () { URL.revokeObjectURL(url); toast('사진을 못 열었습니다'); res(null); };
      img.src = url;
    });
  }
  // 송금
  function won(n) { return (+n || 0).toLocaleString('ko-KR') + '원'; }
  // 자동 답변: 내가 보낼 말을 AI가 대신 써서 입력칸에 넣어 줌 (보내기는 내가)
  var suggesting = {};
  async function autoReply() {
    var r = room; if (suggesting[r]) { toast('쓰는 중입니다'); return; }
    suggesting[r] = true; var t0 = stamp(), bar = $('#fChat'); bar.classList.add('suggesting');
    var ph = tIn.placeholder; tIn.placeholder = '자동 답변 쓰는 중';
    try {
      var done = false, res = '';
      Core.runAI('suggest', { room: r }).then(function (x) { res = x; done = true; }).catch(function () { res = 'failure'; done = true; });
      var d = null;
      for (var i = 0; i < 60; i++) {                 // 작업 끝나길 안 기다리고 저장소를 직접 들여다봄
        await new Promise(function (ok) { setTimeout(ok, i < 5 ? 6000 : 3000); });
        try { d = (await Core.readJSON(RP(r), EMPTY())).data; } catch (e) { d = null; }
        if (d && d.suggest && d.suggest.at >= t0) break;
        if (done && res !== 'success' && i > 3) break;
      }
      var sg = d && d.suggest && d.suggest.at >= t0 ? d.suggest.text : '';
      if (!sg) throw new Error('자동 답변을 못 받았습니다');
      if (room === r) {
        tIn.value = (tIn.value.trim() ? tIn.value.trim() + '\n' : '') + sg;
        grow(tIn, 130); updSend(); tIn.focus(); haptic();
      }
    } catch (e) { toast(e.message || '자동 답변을 못 받았습니다'); }
    finally { suggesting[r] = false; bar.classList.remove('suggesting'); tIn.placeholder = ph; }
  }
  // ------------------------------------------------------------ 전화 (목소리 없이 대사로)
  function mmss(sec) { sec = Math.max(0, Math.round(sec)); return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'); }
  var CALL = null;
  // ---------------------------------------------------------------- 통화 소리 (연결음, 받은 뒤 주변 소음)
  document.addEventListener('pointerdown', function () { try { if (SND.ctx && SND.ctx.state === 'suspended') SND.ctx.resume(); } catch (e) {} }, true);
  var SND = {
    ctx: null, nodes: [], timers: [],
    start: function () {
      try { if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)(); if (this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { this.ctx = null; }
      return this.ctx;
    },
    stop: function () {
      this.bus = null;
      this.timers.forEach(clearInterval); this.timers.forEach(clearTimeout); this.timers = [];
      var c = this.ctx; this.nodes.forEach(function (n) { try { if (n.gain) { n.gain.cancelScheduledValues(c.currentTime); n.gain.setTargetAtTime(0, c.currentTime, .08); } else n.stop(c.currentTime + .4); } catch (e) {} });
      var old = this.nodes; this.nodes = []; setTimeout(function () { old.forEach(function (n) { try { n.disconnect(); } catch (e) {} }); }, 700);
    },
    keep: function (n) { this.nodes.push(n); return n; },
    loud: function () {             // 무음 모드여도 들리게 (아이폰: 소리 재생 세션으로)
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
      try {
        if (!this.sil) { var n = 8000, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = function (o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
          w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
          this.sil = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); this.sil.loop = true; this.sil.setAttribute('playsinline', ''); }
        var pr = this.sil.play(); if (pr && pr.catch) pr.catch(function () {});
      } catch (e) {}
    },
    quiet: function () { try { if (this.sil) this.sil.pause(); } catch (e) {} try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch (e) {} },
    noise: function (kind) {          // white / brown 노이즈 반복 버퍼
      var c = this.ctx, len = c.sampleRate * 4, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0), last = 0;
      for (var i = 0; i < len; i++) { var w = Math.random() * 2 - 1; if (kind === 'brown') { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
      var src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.start(); return this.keep(src);
    },
    bus: null,
    master: function () {           // 멀리서 들리게: 전체 작게 + 먹먹하게
      var c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = .4;
      g.gain.value = .3; g.connect(lp); lp.connect(c.destination); this.keep(g); return (this.bus = g);
    },
    out: function (vol) { var g = this.ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(vol, this.ctx.currentTime, 1.2); g.connect(this.bus || this.ctx.destination); return this.keep(g); },
    filt: function (type, f, q) { var b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; },
    babble: function (n, vol) {      // 사람 많은 곳의 웅성거림. 목소리 흉내(음높이 · 모음)는 기계 같아서 안 냄: 음높이 없는 낮은 소음이 불규칙하게 오르내리기만
      if (n < 3) return;             // 한두 명 말소리는 소음으로도 어색해서 아예 없음
      var c = this.ctx, S = this;
      [[260, .8, 1], [430, .9, .7], [700, 1, .3]].forEach(function (b) {
        var env = c.createGain(), base = .55; env.gain.value = base;
        S.noise('brown').connect(S.filt('bandpass', b[0], b[1])).connect(env); env.connect(S.out(vol * Math.sqrt(n) * b[2] * .55)); S.keep(env);
        var step = function () { var d = .5 + Math.random() * 1.6; env.gain.setTargetAtTime(base * (.6 + Math.random() * .8), c.currentTime, d * .45); S.timers.push(setTimeout(step, d * 1000)); };
        S.timers.push(setTimeout(step, Math.random() * 800));
      });
    },
    bell: function () {             // 걸려 올 때 벨소리
      if (!this.start()) return; this.stop(); this.loud();
      var c = this.ctx, S = this, notes = [659, 784, 988, 784, 659, 523];
      var play = function () { notes.forEach(function (f, i) { var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * .17; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.07, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .3); o.connect(g).connect(c.destination); o.start(t); o.stop(t + .35); }); };
      play(); this.timers.push(setInterval(play, 2200));
      if (navigator.vibrate) { navigator.vibrate([400, 300, 400]); this.timers.push(setInterval(function () { navigator.vibrate([400, 300, 400]); }, 2200)); }
    },
    ring: function () {             // 뚜르르: 440+480Hz, 1초 울리고 2초 쉼
      if (!this.start()) return; this.stop(); this.loud();
      var c = this.ctx, g = c.createGain(); g.gain.value = 0; g.connect(c.destination); this.keep(g);
      [440, 480].forEach(function (f) { var o = c.createOscillator(); o.frequency.value = f; o.connect(g); o.start(); SND.keep(o); });
      var beep = function () { var t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.06, t + .03); g.gain.setValueAtTime(.06, t + 1); g.gain.linearRampToValueAtTime(0, t + 1.04); };
      this.timers.push(setTimeout(beep, 500)); this.timers.push(setInterval(beep, 3000));
    },
    puff: function (dur, f, vol, up) {     // 숨 한 번: 걸러낸 바람소리 (up: 들이쉬기)
      var c = this.ctx; if (!c) return; var t = c.currentTime;
      var len = Math.ceil(c.sampleRate * (dur + .2)), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0), last = 0;
      for (var i = 0; i < len; i++) { var w = Math.random() * 2 - 1; last = (last + .08 * w) / 1.08; d[i] = (w * .35 + last * 2.2); }
      var src = c.createBufferSource(); src.buffer = buf;
      var bp = this.filt('bandpass', f, .7), lp = this.filt('lowpass', f * 2.2), g = c.createGain();
      g.gain.setValueAtTime(0, t);
      if (up) { g.gain.linearRampToValueAtTime(vol, t + dur * .75); g.gain.linearRampToValueAtTime(0, t + dur); }
      else { g.gain.linearRampToValueAtTime(vol, t + dur * .15); g.gain.exponentialRampToValueAtTime(.0005, t + dur); }
      bp.frequency.setValueAtTime(f * (up ? .85 : 1.1), t); bp.frequency.linearRampToValueAtTime(f * (up ? 1.15 : .8), t + dur);
      src.connect(bp); bp.connect(lp); lp.connect(g); g.connect(this.bus || c.destination); src.start(t); src.stop(t + dur + .2);
    },
    click: function (vol) { var c = this.ctx; if (!c) return; var t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.setValueAtTime(2400, t); o.frequency.exponentialRampToValueAtTime(600, t + .03); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + .05); o.connect(g); g.connect(this.bus || c.destination); o.start(t); o.stop(t + .06); },
    rustle: function (vol) { var c = this.ctx; if (!c) return; var S = this, n = 3 + Math.floor(Math.random() * 4); for (var i = 0; i < n; i++) (function (k) { setTimeout(function () { if (S.ctx) S.puff(.12 + Math.random() * .2, 2600 + Math.random() * 1800, vol * (.5 + Math.random() * .5), false); }, k * (70 + Math.random() * 120)); })(i); },
    life: function () {             // 저쪽 사람 기척: 숨소리, 가끔 부스럭
      var S = this; if (!S.ctx) return;
      var breathe = function () { if (!S.bus || Math.random() < .55) return; S.puff(1.2, 620, .018, true); S.timers.push(setTimeout(function () { if (S.bus) S.puff(1.8, 460, .022, false); }, 1350)); };      // 아주 작게, 가끔만
      S.timers.push(setInterval(breathe, 7000 + Math.random() * 3000));
      S.timers.push(setInterval(function () { if (S.bus && Math.random() < .25) S.rustle(.03); }, 11000));
    },
    cue: function (text) {          // 대사 속 행동에 맞는 소리
      if (!this.bus || !text) return; var S = this, t = String(text);
      if (/한숨|후우|하아/.test(t)) S.puff(2.2, 420, .14, false);
      if (/하품/.test(t)) { S.puff(1.4, 700, .1, true); setTimeout(function () { S.puff(1.8, 380, .1, false); }, 1500); }
      if (/라이터|불을 붙|불 붙/.test(t)) { S.click(.06); setTimeout(function () { S.click(.05); S.puff(.5, 1600, .05, false); }, 260); }
      if (/연기|담배.*(빨|피)|빨아들/.test(t)) S.puff(1.6, 520, .09, true);
      if (/웃|피식|큭|ㅋ|하하/.test(t)) { [0, 160, 320].forEach(function (d, i) { setTimeout(function () { S.puff(.13, 900, .07 - i * .015, false); }, d); }); }
      if (/뒤척|이불|부스럭|몸을 돌|돌아눕/.test(t)) S.rustle(.08);
      if (/걷|걸음|발소리|계단/.test(t)) { for (var i = 0; i < 5; i++) setTimeout(function () { S.puff(.09, 180, .12, false); }, i * 480); }
    },
    amb: function (kind) {
      if (!this.start()) return; this.stop(); this.loud();
      var c = this.ctx, S = this, k = kind || '실내';
      S.master();
      var room = function (v) { S.noise('brown').connect(S.filt('lowpass', 260)).connect(S.out(v)); };
      var blips = function (every, fn) { S.timers.push(setInterval(function () { if (Math.random() < .5) fn(); }, every)); };
      var ping = function (f, v, d) { var o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(g).connect(S.bus); o.start(t); o.stop(t + d + .05); };
      var swell = function (src, f, base, depth, sec) { var g = S.out(base); src.connect(S.filt('lowpass', f)).connect(g); var up = true; S.timers.push(setInterval(function () { g.gain.setTargetAtTime(up ? base + depth * Math.random() : base, c.currentTime, sec / 3); up = !up; }, sec * 1000)); };
      if (k === '방 안 조용') room(.03);
      else if (k === '실내') { room(.05); S.babble(1, .025); S.noise('white').connect(S.filt('bandpass', 120, 8)).connect(S.out(.01)); }
      else if (k === '길거리') { S.babble(3, .03); swell(S.noise('brown'), 500, .08, .1, 4); S.noise('white').connect(S.filt('bandpass', 900, .5)).connect(S.out(.008)); blips(5000, function () { ping(1600 + Math.random() * 1200, .012, .5); }); }
      else if (k === '차 안') { S.noise('brown').connect(S.filt('lowpass', 140)).connect(S.out(.14)); swell(S.noise('white'), 700, .006, .01, 3); }
      else if (k === '옥상 바람') { S.babble(2, .012); swell(S.noise('white'), 400, .01, .05, 2.5); room(.03); }
      else if (k === '비 오는 밖') { S.noise('white').connect(S.filt('highpass', 1800)).connect(S.out(.03)); S.noise('brown').connect(S.filt('lowpass', 300)).connect(S.out(.05)); blips(300, function () { ping(3000 + Math.random() * 3000, .006, .04); }); }
      else if (k === '카페') { S.babble(5, .035); swell(S.noise('brown'), 900, .05, .04, 2); S.noise('white').connect(S.filt('bandpass', 600, 1.2)).connect(S.out(.012)); blips(2600, function () { ping(2400 + Math.random() * 1800, .02, .25); }); }
      else if (k === '시끄러운 술자리') { S.babble(8, .05); swell(S.noise('brown'), 1200, .1, .08, 1.2); S.noise('white').connect(S.filt('bandpass', 700, 1)).connect(S.out(.03)); blips(1500, function () { ping(2000 + Math.random() * 2500, .03, .3); }); }
      else if (k === '편의점') { room(.04); S.babble(1, .03); S.noise('white').connect(S.filt('bandpass', 180, 10)).connect(S.out(.012)); blips(7000, function () { ping(1318, .02, .25); setTimeout(function () { ping(1046, .02, .4); }, 260); }); }
      else if (k === '지하철') { S.noise('brown').connect(S.filt('lowpass', 220)).connect(S.out(.16)); swell(S.noise('white'), 1400, .01, .03, 1.6); S.babble(2, .015); blips(9000, function () { ping(880, .018, .35); setTimeout(function () { ping(660, .018, .5); }, 380); }); }
      else if (k === '버스 안') { S.noise('brown').connect(S.filt('lowpass', 180)).connect(S.out(.13)); swell(S.noise('brown'), 420, .03, .05, 2.2); S.babble(2, .018); blips(11000, function () { ping(1175, .02, .3); }); }
      else if (k === '바닷가') { swell(S.noise('white'), 700, .01, .09, 5); swell(S.noise('brown'), 300, .05, .06, 7); blips(8000, function () { ping(2600 + Math.random() * 500, .01, .35); setTimeout(function () { ping(2300 + Math.random() * 400, .008, .4); }, 300); }); }
      else if (k === '공원') { room(.025); swell(S.noise('white'), 500, .006, .02, 3.5); S.babble(1, .012); blips(1800, function () { var f = 3200 + Math.random() * 1600; ping(f, .012, .09); setTimeout(function () { ping(f * 1.12, .012, .09); }, 110); setTimeout(function () { ping(f * .95, .01, .12); }, 230); }); }
      else if (k === '밤길') { room(.03); swell(S.noise('white'), 350, .004, .015, 4); blips(700, function () { ping(4300 + Math.random() * 300, .006, .05); setTimeout(function () { ping(4300 + Math.random() * 300, .006, .05); }, 70); }); blips(14000, function () { swell(S.noise('brown'), 500, .0, .08, 2); }); }
      else if (k === '부엌') { room(.04); S.noise('white').connect(S.filt('highpass', 2600)).connect(S.out(.012)); S.noise('white').connect(S.filt('bandpass', 140, 9)).connect(S.out(.012)); blips(2400, function () { ping(1900 + Math.random() * 1500, .016, .08); }); blips(6500, function () { ping(700 + Math.random() * 200, .012, .12); }); }
      else if (k === '도서관') { room(.02); blips(5200, function () { var n = S.noise('white'), g = c.createGain(), t = c.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.02, t + .08); g.gain.exponentialRampToValueAtTime(.0001, t + .5); n.connect(S.filt('highpass', 2500)).connect(g).connect(S.bus); }); blips(9000, function () { ping(180, .02, .12); }); }
      else if (k === '강의실') { S.babble(6, .03); room(.05); blips(4200, function () { ping(300 + Math.random() * 120, .02, .1); }); blips(7000, function () { ping(2200 + Math.random() * 900, .012, .2); }); }
      else if (k === 'PC방') { S.babble(3, .02); S.noise('white').connect(S.filt('bandpass', 200, 6)).connect(S.out(.02)); room(.04); blips(260, function () { ping(1700 + Math.random() * 700, .005, .03); }); blips(5200, function () { ping(520 + Math.random() * 300, .012, .3); }); }
      else if (k === '노래방') { S.babble(4, .04); swell(S.noise('brown'), 160, .1, .1, .5); blips(600, function () { ping([262, 330, 392, 440, 523][Math.floor(Math.random() * 5)], .02, .45); }); }
      else room(.04);
    }
  };
  function callLines(id) { return store.chat.filter(function (m) { return m.call === id && !m.callEnd && (vis(m.text) || m.callStart); }); }
  function scriptHTML(id) {
    var info = roomInfo(room);
    return callLines(id).filter(function (m) { return vis(m.text); }).map(function (m) {
      var nm = m.from === 'me' ? pname(roomMe(room)) : pname(info.group ? (m.who || 'main') : (info.pid || 'main'));
      return '<div class="cl ' + (m.from === 'me' ? 'me' : 'him') + '"><b>' + esc(nm) + '</b><span>' + esc(vis(m.text)).replace(/\*([^*\n]+)\*/g, '<i class="cact">$1</i>') + '</span></div>';
    }).join('');
  }
  // 통화 탭: 최근 통화 기록 + 친구에게 바로 걸기
  var callBack = '';
  $('#bCallBack') && ($('#bCallBack').onclick = function () { go(callBack && callBack !== 'vCall' ? callBack : 'vRooms'); });
  function renderCalls() {
    var L = $('#callList'); if (!L) return;
    var recs = [];
    Object.keys(stores).forEach(function (r) { ((stores[r] || {}).chat || []).forEach(function (m) { if (m.callEnd) recs.push({ r: r, m: m }); }); });
    recs.sort(function (a, b) { return a.m.at < b.m.at ? 1 : -1; });
    var h = '';
    if (recs.length) h += '<div class="fsub cbkh"><span>최근 통화</span><button type="button" data-callbk>전체 백업</button></div>' + recs.slice(0, 30).map(function (o) {
      var x = roomInfo(o.r), sec = o.m.callEnd.sec;
      return '<button class="frow callrec" type="button" data-callroom="' + esc(o.r) + '" data-cid="' + esc(o.m.callEnd.id) + '"><div class="av" data-pid="' + esc(x.group ? '' : (x.pid || 'main')) + '"></div><div class="ft"><b' + (sec ? '' : ' class="missed"') + '>' + esc(x.name) + '</b><span>' + (sec ? '음성통화 ' + mmss(sec) : '취소') + ' · ' + esc((+o.m.at.slice(5, 7)) + '/' + (+o.m.at.slice(8, 10)) + ' ' + timeLabel(o.m.at)) + '</span></div>'
        + '<i class="cgo" data-callgo="' + esc(o.r) + '"><svg viewBox="0 0 24 24"><path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/></svg></i></button>';
    }).join('');
    h += '<div class="fsub">친구</div>' + friendIds().map(function (pid) {
      return '<button class="frow" type="button" data-callgo="' + esc(pid) + '"><div class="av" data-pid="' + esc(pid) + '"></div><div class="ft"><b>' + esc(pname(pid)) + '</b></div><i class="cgo"><svg viewBox="0 0 24 24"><path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/></svg></i></button>';
    }).join('');
    L.innerHTML = h;
    L.querySelectorAll('.av[data-pid]').forEach(function (el) { if (el.dataset.pid) avatarHTML(el, el.dataset.pid); else cherryAv(el); });
  }
  $('#callList') && $('#callList').addEventListener('click', async function (e) {
    if (e.target.closest('[data-callbk]')) { callBackupAll(); return; }
    var g = e.target.closest('[data-callgo]'), rec = e.target.closest('.callrec');
    if (g && (g.classList.contains('cgo') || !rec)) { haptic(); SND.start(); if (pcNarrow()) { popCall(g.dataset.callgo); return; } await openRoom(g.dataset.callgo); setTimeout(function () { callFrom(room); }, 250); return; }
    if (rec) { await openRoom(rec.dataset.callroom); setTimeout(function () { callScript(rec.dataset.cid); }, 200); }
  });
  // ---------------------------------------------------------------- 걸려 오는 전화
  var rang = {}; try { rang = JSON.parse(localStorage.getItem('cherry_rang') || '{}') || {}; } catch (e) {}
  function popCall(r, inc) {
    var w = window.open(location.pathname + '?room=' + encodeURIComponent(r) + (inc ? '&ring=' + encodeURIComponent(inc) : '&call=1'), 'cherry-call', winFeat('call', 400, 720));
    if (w) w.focus(); else toast('팝업이 막혔습니다');
  }
  function checkRing() {
    if (CALL || document.querySelector('.ringov') || (SOLO && !RINGQ)) return;
    var now = Date.now();
    Object.keys(stores).some(function (r) {
      var c = stores[r].chat || [];
      for (var i = c.length - 1; i >= 0 && i > c.length - 6; i--) {
        var m = c[i]; if (!m.ring || rang[m.ring]) continue;
        if (c.some(function (x) { return x.call === m.ring; })) continue;
        var age = now - Date.parse(m.at); if (!(age < 75000) || age < -60000) continue;
        rang[m.ring] = 1; try { localStorage.setItem('cherry_rang', JSON.stringify(rang)); } catch (e) {}
        if ((wide() || pcNarrow()) && !SOLO) { popCall(r, m.ring); return true; }
        ringIn(r, m); return true;
      }
    });
  }
  function ringIn(r, m) {
    var info = roomInfo(r), ov = document.createElement('div'); ov.className = 'callov ringov';
    ov.innerHTML = '<div class="chead"><div class="av huge" id="rAv"></div><b></b><small>음성통화</small></div><div class="cscript"></div>'
      + '<div class="rbtns"><button type="button" class="chang" data-r="no" aria-label="거절"><svg viewBox="0 0 24 24"><path d="M3 13.5c5-4.5 13-4.5 18 0l-2.2 2.6-3.6-1.4v-2.4a11 11 0 0 0-6.4 0v2.4l-3.6 1.4z"/></svg></button>'
      + '<button type="button" class="chang ok" data-r="ok" aria-label="받기"><svg viewBox="0 0 24 24"><path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/></svg></button></div>';
    document.body.appendChild(ov); syncBar();
    ov.querySelector('.chead b').textContent = pname(info.pid || 'main'); avatarHTML(ov.querySelector('#rAv'), info.pid || 'main'); callBg(ov, info.pid || 'main');
    SND.start(); SND.bell(); haptic();
    var to = setTimeout(function () { done('miss'); }, 40000);
    function done(how) {
      clearTimeout(to); SND.stop(); SND.quiet(); ov.classList.add('out'); setTimeout(function () { ov.remove(); syncBar(); }, 250);
      if (how === 'ok') { openRoom(r).then(function () { setTimeout(function () { startCall(m.ring); }, 200); }); return; }
      var rec = { id: uid('m'), from: 'me', text: '', at: stamp(), dev: DEV, call: m.ring, callEnd: { id: m.ring, sec: 0, missed: true } };
      if (room === r && curTab === 'vChat') send(rec);
      else { localAdd(r, rec); }
      if (SOLO) setTimeout(function () { window.close(); }, 400);
    }
    ov.addEventListener('click', function (e) { var b = e.target.closest('[data-r]'); if (b) { SND.start(); done(b.dataset.r === 'ok' ? 'ok' : 'no'); } });
  }
  var RINGQ = (location.search.match(/[?&]ring=([^&]+)/) || [])[1] || '';
  // 전화 걸 때 어느 프로필로 걸지 고르기 (멀티프로필이 있을 때만)
  function callFrom(r) {
    var info = roomInfo(r), mps = Object.keys(cfg.personas || {}).filter(function (k) { return !(cfg.personas[k] || {}).removed; });
    if (info.group || !mps.length) { startCall(); return; }
    var cur = roomMe(r), opts = ['me'].concat(mps.map(function (k) { return 'me:' + k; }));
    var ov = document.createElement('div'); ov.className = 'cpick';
    ov.innerHTML = '<div class="cpsheet"><b class="cpt">' + esc(pname(info.pid)) + '</b>' + opts.map(function (pid) {
      return '<button type="button" data-cp="' + esc(pid) + '"><span class="av" data-pid="' + esc(pid) + '"></span><span class="cpn">' + esc(pname(pid)) + '</span>' + (pid === cur ? '<i class="cpon"></i>' : '') + '</button>';
    }).join('') + '</div>';
    document.body.appendChild(ov);
    ov.querySelectorAll('.av[data-pid]').forEach(function (el) { avatarHTML(el, el.dataset.pid); });
    var close = function () { ov.classList.add('out'); setTimeout(function () { ov.remove(); }, 220); };
    ov.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-cp]'); if (!b) { if (e.target === ov) close(); return; }
      haptic(); close(); var pid = b.dataset.cp;
      if (pid === cur) { startCall(); return; }
      var era = info.era === 'now' ? 'now' : '', all = roomList().filter(function (x) { return !x.group && x.pid === info.pid && roomMe(x.id) === pid; });
      var t = all.find(function (x) { return (x.era === 'now' ? 'now' : '') === era; }) || all[0];
      var to = t && t.id;
      if (!to) {
        to = 'r' + Date.now().toString(36);
        await saveRooms(function (rs) { rs.push({ id: to, name: pname(info.pid), members: [info.pid], era: era, persona: pid === 'me' ? undefined : pid.slice(3) }); });
      }
      await openRoom(to); setTimeout(startCall, 250);
    });
  }
  function callBg(ov, pid) {        // 통화 화면 배경: 상대 프사를 흐리게
    var src = pphoto(pid); if (!src) return;
    Core.imageURL(src).then(function (u) { if (!u) return; var d = document.createElement('div'); d.className = 'cbg'; d.style.backgroundImage = 'url("' + u + '")'; ov.insertBefore(d, ov.firstChild); }).catch(function () {});
  }
  function startCall(inc) {
    if (CALL) return;
    if ((wide() || pcNarrow()) && !SOLO) { popCall(room, inc); return; }       // PC: 통화는 따로 창으로
    var r = room, info = roomInfo(r), id = inc || uid('c'), who = info.group ? info.name : pname(info.pid || 'main');
    var ov = document.createElement('div'); ov.className = 'callov';
    ov.innerHTML = '<button type="button" class="cmini" id="cMini" aria-label="작게"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button><div class="chead"><div class="av huge" id="cAv"></div><b></b><small id="cTime">거는 중</small></div>'
      + '<div class="cscript" id="cScript"></div>'
      + '<form class="cbar" id="cForm"><button type="button" class="cmic" id="cMic" aria-label="말하기"><svg viewBox="0 0 24 24"><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg></button>'
      + '<input id="cIn" autocomplete="off" placeholder="말하기"><button type="submit" class="csend" aria-label="보내기"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></form>'
      + '<button type="button" class="chang" id="cHang" aria-label="끊기"><svg viewBox="0 0 24 24"><path d="M3 13.5c5-4.5 13-4.5 18 0l-2.2 2.6-3.6-1.4v-2.4a11 11 0 0 0-6.4 0v2.4l-3.6 1.4z"/></svg></button>';
    document.body.appendChild(ov); syncBar();
    ov.querySelector('.chead b').textContent = who;
    if (info.group) ov.querySelector('#cAv').textContent = info.name.slice(0, 1); else { avatarHTML(ov.querySelector('#cAv'), info.pid || 'main'); callBg(ov, info.pid || 'main'); }
    CALL = { id: id, room: r, ov: ov, t0: inc ? Date.now() : 0, tick: null, inc: !!inc };
    haptic();
    send(inc ? { call: id, callStart: true, incoming: true, text: '' } : { call: id, callStart: true, text: '' });
    if (inc) SND.start(); else SND.ring();
    var tick = function () { var t = $('#cTime'); if (!t || !CALL) return; t.textContent = CALL.t0 ? mmss((Date.now() - CALL.t0) / 1000) : '거는 중'; };
    CALL.tick = setInterval(tick, 1000);
    var inp = ov.querySelector('#cIn');
    ov.querySelector('#cForm').onsubmit = function (e) { e.preventDefault(); var v = inp.value.trim(); if (!v) { inp.focus(); return; } inp.value = ''; send({ call: id, text: v }); renderCall(); inp.focus(); };        // 보내도 키보드는 그대로
    ov.querySelectorAll('#cForm button[type=submit], #cForm .send').forEach(function (bt) { ['mousedown', 'touchend'].forEach(function (ev) { bt.addEventListener(ev, function (e) { if (document.activeElement !== inp) return; e.preventDefault(); if (ev === 'touchend') ov.querySelector('#cForm').requestSubmit ? ov.querySelector('#cForm').requestSubmit() : ov.querySelector('#cForm').dispatchEvent(new Event('submit', { cancelable: true })); }); }); });        // 보내기 버튼을 눌러도 입력창 초점이 안 빠지게
    ov.querySelector('#cHang').onclick = endCall;
    ov.querySelector('#cMini').onclick = function (e) { e.stopPropagation(); inp.blur(); ov.classList.add('mini'); setTimeout(syncBar, 0); var sc1 = $('#cScript'); if (sc1) setTimeout(function () { sc1.scrollTop = sc1.scrollHeight; }, 0); };        // 통화 창 내리기: 위에 작은 알약으로
    ov.addEventListener('click', function (e) { if (!ov.classList.contains('mini') || e.target.closest('#cForm')) return; e.preventDefault(); e.stopPropagation(); ov.classList.remove('mini', 'noscr'); setTimeout(syncBar, 0); renderCall(); var sc0 = $('#cScript'); if (sc0) sc0.scrollTop = sc0.scrollHeight; }, true);
    (function () {        // 아래로 쓸면 내리기. 내린 카드에선 위아래로 쓸면 대사 접기/펴기
      var y0 = 0, x0 = 0, on = 0, drag = 0, dy = 0;
      var mv = function (e) {
        var t = e.touches[0]; dy = t.clientY - y0; var dx = t.clientX - x0;
        if (ov.classList.contains('mini')) return;
        if (!drag) { if (dy > 12 && Math.abs(dy) > Math.abs(dx) * 1.3) drag = 1; else if (dy < -12 || Math.abs(dx) > 14) { on = 0; ov.removeEventListener('touchmove', mv); } return; }
        if (e.cancelable) e.preventDefault();
        ov.style.transition = 'none'; ov.style.transform = 'translateY(' + Math.max(0, dy) + 'px)'; ov.style.opacity = String(Math.max(.4, 1 - dy / 600));
      };
      ov.addEventListener('touchstart', function (e) {
        on = 0; drag = 0; dy = 0;
        if (e.touches.length !== 1 || e.target.closest('#cForm,button')) return;
        var sc = e.target.closest('.cscript');
        if (!ov.classList.contains('mini') && sc && sc.scrollTop > 0) return;       // 대사가 위로 더 있으면 그건 그냥 넘겨 보기
        y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; on = 1;
        ov.addEventListener('touchmove', mv, { passive: false });
      }, { passive: true });
      var end = function () {
        if (!on) return; on = 0; ov.removeEventListener('touchmove', mv);
        if (ov.classList.contains('mini')) { if (Math.abs(dy) > 24) { ov.classList.toggle('noscr'); haptic(); var s2 = $('#cScript'); if (s2) s2.scrollTop = s2.scrollHeight; } return; }
        if (!drag) return; drag = 0;
        ov.style.transition = ''; ov.style.transform = ''; ov.style.opacity = '';
        if (dy > 90) ov.querySelector('#cMini').click();
      };
      ov.addEventListener('touchend', end); ov.addEventListener('touchcancel', end);
    })();
    inp.addEventListener('input', function () { var r0 = CALL && CALL.room; if (r0 && timers[r0]) callHold(r0); });      // 아직 치는 중이면 기다림
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition, mic = ov.querySelector('#cMic');
    if (!SR) mic.hidden = true;
    else mic.onclick = function () {
      if (CALL.rec) { try { CALL.rec.stop(); } catch (e) {} return; }
      var rec = new SR(); rec.lang = 'ko-KR'; rec.interimResults = true; rec.continuous = false; CALL.rec = rec; mic.classList.add('on'); haptic();
      rec.onresult = function (ev) { var t = ''; for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript; inp.value = t; if (ev.results[ev.results.length - 1].isFinal) { var v = t.trim(); inp.value = ''; if (v) { send({ call: id, text: v }); renderCall(); } } };
      rec.onend = rec.onerror = function () { mic.classList.remove('on'); CALL && (CALL.rec = null); };
      try { rec.start(); } catch (e) { mic.classList.remove('on'); CALL.rec = null; }
    };
    renderCall();
  }
  function renderCall() {
    if (!CALL || room !== CALL.room) return;
    var sc = $('#cScript'); if (!sc) return;
    if (!CALL.hung && store.chat.some(function (m) { return m.call === CALL.id && m.hang; })) { CALL.hung = 1; var hc = CALL; setTimeout(function () { if (CALL === hc) endCall(true); }, 1800); }
    if (!CALL.ambOn && store.chat.some(function (m) { return m.call === CALL.id && m.from === 'ai'; })) { if (!CALL.t0) CALL.t0 = Date.now(); CALL.ambOn = 1; haptic(); var a0 = store.chat.filter(function (m) { return m.call === CALL.id && m.amb; })[0]; CALL.ambK = a0 ? a0.amb : '실내'; SND.amb(CALL.ambK); SND.life(); CALL.cued = {}; store.chat.forEach(function (m) { if (m.call === CALL.id) CALL.cued[m.id] = 1; }); }
    if (CALL.ambOn && CALL.cued) store.chat.forEach(function (m) { if (m.call === CALL.id && m.from === 'ai' && !CALL.cued[m.id]) { CALL.cued[m.id] = 1; if (m.amb && CALL.ambK && m.amb !== CALL.ambK) { CALL.ambK = m.amb; SND.amb(m.amb); SND.life(); } SND.cue(m.text); } });        // 통화 중에 자리를 옮기면 배경 소리도 바뀜
    var near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
    sc.innerHTML = scriptHTML(CALL.id) + (busyR[CALL.room] || timers[CALL.room] ? '<div class="cl him wait"><span class="cdots"><i></i><i></i><i></i></span></div>' : '');
    if (near || (CALL.ov && CALL.ov.classList.contains('mini'))) sc.scrollTop = sc.scrollHeight;        // 내려 둔 창은 늘 마지막 말이 보이게
  }
  function callHold(r) {        // 통화: 마지막으로 말하거나 치고 5초 조용하면 답 (말하는 중엔 안 끊음)
    clearTimeout(timers[r]);
    timers[r] = setTimeout(function () {
      timers[r] = null;
      var i0 = CALL && CALL.ov && CALL.ov.querySelector('#cIn');
      if (CALL && (CALL.rec || (i0 && i0.value.trim()))) { callHold(r); return; }
      fire(r, true);
    }, 5000);
  }
  function endCall(them) {
    if (!CALL) return;
    if (them === true && CALL.ov) { var ct = CALL.ov.querySelector('#cTime'); if (ct) ct.textContent = '통화 종료'; }
    var c = CALL; CALL = null; clearInterval(c.tick); SND.stop(); SND.quiet(); try { c.rec && c.rec.stop(); } catch (e) {}
    var dl = them === true ? 900 : 0; setTimeout(function () { c.ov.classList.add('out'); syncBar(); setTimeout(function () { c.ov.remove(); syncBar(); }, 250); }, dl); haptic();
    var sec = c.t0 ? (Date.now() - c.t0) / 1000 : 0;
    if (room === c.room) send({ callEnd: { id: c.id, sec: Math.round(sec) }, call: c.id, text: '' });
    if (SOLO && /[?&](call|ring)=/.test(location.search)) setTimeout(function () { window.close(); }, 1200);
  }
  function callText(r, id) {        // 통화 한 통을 글로 (백업 · 복사용)
    var c = (stores[r] || {}).chat || [], info = roomInfo(r), end = c.filter(function (m) { return m.callEnd && m.callEnd.id === id; })[0], first = c.filter(function (m) { return m.call === id; })[0];
    var at = (first || end || {}).at || '', head = '[' + info.name + '] ' + at.slice(0, 10) + ' ' + at.slice(11, 16) + (end && end.callEnd.sec ? ' · ' + mmss(end.callEnd.sec) : ' · 취소');
    var lines = c.filter(function (m) { return m.call === id && !m.callEnd && vis(m.text); }).map(function (m) { return (m.from === 'me' ? pname(roomMe(r)) : pname(info.group ? (m.who || 'main') : (info.pid || 'main'))) + ': ' + vis(m.text); });
    return head + '\n' + (lines.join('\n') || '(대화 없이 끝난 통화)');
  }
  function saveText(name, text) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' }), file = null; try { file = new File([blob], name, { type: 'text/plain' }); } catch (e) {}
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file] }).catch(function () {}); return; }
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function callBackupAll() {
    var recs = []; Object.keys(stores).forEach(function (r) { ((stores[r] || {}).chat || []).forEach(function (m) { if (m.callEnd) recs.push({ r: r, m: m }); }); });
    if (!recs.length) { toast('통화 기록이 없습니다'); return; }
    recs.sort(function (a, b) { return a.m.at < b.m.at ? -1 : 1; });
    saveText('체리톡_통화_' + stamp().slice(0, 10).replace(/-/g, '') + '.txt', recs.map(function (o) { return callText(o.r, o.m.callEnd.id); }).join('\n\n────────\n\n'));
  }
  function callScript(id) {
    var box = full('통화 내용'), r = room; box.innerHTML = '<div class="cscript static">' + (scriptHTML(id) || '<p class="note pad">대화 없이 끝난 통화</p>') + '</div><div class="acts cbk"><button type="button" class="btn" data-cbk="copy">복사</button><button type="button" class="btn" data-cbk="save">저장</button></div>';
    box.onclick = function (e) { var b = e.target.closest('[data-cbk]'); if (!b) return; var t = callText(r, id); if (b.dataset.cbk === 'copy') navigator.clipboard.writeText(t).then(function () { toast('복사했습니다'); }, function () { toast('복사를 못 했습니다'); }); else saveText('체리톡_통화_' + (t.slice(t.indexOf('] ') + 2, t.indexOf('] ') + 12).replace(/-/g, '')) + '.txt', t); };
  }
  // 선물 · 위치 · 일정 · 링크 보내기 창 (종류마다 칸이 다름)
  function shareBox(kind) {
    var RK = 'sh_recent_' + kind, rec = []; try { rec = JSON.parse(localStorage.getItem(RK) || '[]') || []; } catch (e) {}
    var clean = function (v) { return String(v || '').replace(/[()·|]/g, ' ').replace(/\s+/g, ' ').trim(); };
    var chips = function (list) { return list.length ? '<div class="shq">' + list.map(function (x) { return '<button type="button" data-shq="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' : ''; };
    var uniq = function (a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); };
    var T = { gift: '선물', loc: '위치', plan: '일정', link: '링크', voice: '음성메시지' }[kind], h = '<div class="box mbox shbox"><h3>' + T + '</h3>';
    if (kind === 'gift') h += '<input class="mi2 sh1" maxlength="30" placeholder="선물">' + chips(uniq(rec.concat(['커피', '케이크', '꽃다발', '초콜릿', '치킨', '아이스크림'])).slice(0, 8)) + '<input class="mi2 sh2" maxlength="40" placeholder="한마디">';
    else if (kind === 'voice') h += '<textarea class="mi2 sh1 vmin" rows="3" maxlength="300" placeholder="말할 내용"></textarea><div class="shq shvo">' + ['작게', '잠긴 목소리로', '웃으면서', '숨차게', '졸린 목소리로', '울먹이면서'].map(function (x) { return '<button type="button" data-shv="' + x + '">' + x + '</button>'; }).join('') + '</div>';
    else if (kind === 'loc') h += '<input class="mi2 sh1" maxlength="30" placeholder="장소">' + chips(uniq(rec.concat(['집', '학교', '회사', '카페', '편의점', '역 앞'])).slice(0, 8)) + '<div class="shseg"><button type="button" class="on" data-shm="">지금 여기</button><button type="button" data-shm="여기서 보자">여기서 보자</button><button type="button" data-shm="여기로 와">여기로 와</button></div>';
    else if (kind === 'plan') { var n = new Date(), d0 = ymd(n);
      h += '<input class="mi2 sh1" maxlength="30" placeholder="일정">' + chips(uniq(rec.concat(['밥', '영화', '카페', '산책', '술'])).slice(0, 7))
        + '<div class="shrow"><input class="mi2 shd" type="date" value="' + d0 + '" min="' + d0 + '"><input class="mi2 sht" type="time" value=""></div>'
        + '<div class="shseg shday"><button type="button" data-shday="0" class="on">오늘</button><button type="button" data-shday="1">내일</button><button type="button" data-shday="2">모레</button><button type="button" data-shday="w">이번 주말</button></div>'; }
    else h += '<input class="mi2 sh1" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="300" placeholder="https://"><button type="button" class="shpaste">붙여넣기</button><input class="mi2 sh2" maxlength="40" placeholder="제목">';
    h += '<div class="acts"><button class="btn" type="button">취소</button><button class="btn pri" type="button">보내기</button></div></div>';
    layer.className = 'layer mid'; layer.innerHTML = h; layer.hidden = false;
    var a = $('.sh1', layer), b2 = $('.sh2', layer), bs = layer.querySelectorAll('.acts button'), mode = '';
    layer.querySelectorAll('[data-shq]').forEach(function (q) { q.onclick = function () { a.value = q.dataset.shq; haptic(); }; });
    layer.querySelectorAll('[data-shm]').forEach(function (q) { q.onclick = function () { mode = q.dataset.shm; layer.querySelectorAll('[data-shm]').forEach(function (x) { x.classList.toggle('on', x === q); }); }; });
    layer.querySelectorAll('[data-shday]').forEach(function (q) { q.onclick = function () { var d = new Date(), k = q.dataset.shday; if (k === 'w') d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7)); else d.setDate(d.getDate() + +k); $('.shd', layer).value = ymd(d); layer.querySelectorAll('[data-shday]').forEach(function (x) { x.classList.toggle('on', x === q); }); }; });
    layer.querySelectorAll('[data-shv]').forEach(function (q) { q.onclick = function () { mode = mode === q.dataset.shv ? '' : q.dataset.shv; layer.querySelectorAll('[data-shv]').forEach(function (x) { x.classList.toggle('on', x.dataset.shv === mode); }); haptic(); }; });
    if ($('.shd', layer)) $('.shd', layer).onchange = function () { layer.querySelectorAll('[data-shday]').forEach(function (x) { x.classList.remove('on'); }); };
    if ($('.shpaste', layer)) $('.shpaste', layer).onclick = function () { try { navigator.clipboard.readText().then(function (t) { t = String(t || '').trim(); if (t) a.value = t; }, function () { a.focus(); }); } catch (e) { a.focus(); } };
    a.focus(); bs[0].onclick = closeLayer;
    bs[1].onclick = function () {
      var v = clean(a.value), out = '';
      if (kind === 'link') { v = String(a.value || '').trim().replace(/[()\s]/g, ''); if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v; if (!/^https?:\/\/[^.\s]+\.[^\s]+/i.test(v)) { a.focus(); return; } var tt = clean(b2.value); out = '(링크: ' + (tt ? tt + ' · ' : '') + v + ')'; }
      else { if (!v) { a.focus(); return; }
        if (kind === 'voice') { closeLayer(); send({ text: '(음성메시지: ' + (mode ? mode + ' · ' : '') + v + ')' }); return; }
        if (kind === 'gift') { var ms0 = clean(b2.value); out = '(선물: ' + v + (ms0 ? ' · ' + ms0 : '') + ')'; }
        else if (kind === 'loc') out = '(위치: ' + v + (mode ? ' · ' + mode : '') + ')';
        else { var dv = $('.shd', layer).value, tv = $('.sht', layer).value, d = dv ? new Date(dv + 'T00:00') : new Date(), w = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + '일월화수목금토'[d.getDay()] + '요일';
          if (tv) { var hh = +tv.split(':')[0], mm = tv.split(':')[1]; w += ' ' + (hh < 12 ? '오전' : '오후') + ' ' + (hh % 12 || 12) + '시' + (mm !== '00' ? ' ' + (+mm) + '분' : ''); }
          out = '(일정: ' + v + ' · ' + w + ')'; }
        try { localStorage.setItem(RK, JSON.stringify(uniq([v].concat(rec)).slice(0, 5))); } catch (e) {} }
      closeLayer(); send({ text: out });
    };
  }
  document.addEventListener('click', function (e) { var c = e.target.closest('.shc[data-shurl]'); if (!c || (typeof capSel !== 'undefined' && capSel)) return; try { window.open(c.dataset.shurl, '_blank', 'noopener'); } catch (er) {} });
  // ------------------------------------------------------------ 오목
  var OMN = 15, OMD = [[1, 0], [0, 1], [1, 1], [1, -1]];
  function omLoad(r) { try { var g = JSON.parse(localStorage.getItem('omok_' + r) || 'null'); if (g && Array.isArray(g.mv)) return g; } catch (e) {} return { mv: [], first: 'me', done: '' }; }
  function omRec(r) { try { var v = JSON.parse(localStorage.getItem('omok_rec_' + r) || 'null'); if (Array.isArray(v) && v.length === 3) return v.map(function (n) { return +n || 0; }); } catch (e) {} return [0, 0, 0]; }        // 이 방 전적: 내 승 · 패 · 무
  function omSave(r, g) { try { localStorage.setItem('omok_' + r, JSON.stringify(g)); } catch (e) {} }
  function omGrid(mv) { var b = []; for (var i = 0; i < OMN * OMN; i++) b.push(0); mv.forEach(function (p, i) { b[p[1] * OMN + p[0]] = i % 2 ? 2 : 1; }); return b; }
  function omIn(x, y) { return x >= 0 && y >= 0 && x < OMN && y < OMN; }
  function omRun(b, x, y, dx, dy, c) { var n = 0; x += dx; y += dy; while (omIn(x, y) && b[y * OMN + x] === c) { n++; x += dx; y += dy; } return [n, omIn(x, y) && b[y * OMN + x] === 0]; }
  function omWin(b, x, y) { var c = b[y * OMN + x]; return OMD.some(function (d) { return 1 + omRun(b, x, y, d[0], d[1], c)[0] + omRun(b, x, y, -d[0], -d[1], c)[0] >= 5; }); }
  function omScore(b, x, y, c) {
    var s = 0;
    OMD.forEach(function (d) {
      var a = omRun(b, x, y, d[0], d[1], c), z = omRun(b, x, y, -d[0], -d[1], c), n = 1 + a[0] + z[0], o = (a[1] ? 1 : 0) + (z[1] ? 1 : 0);
      if (n >= 5) s += 1000000; else if (n === 4) s += o === 2 ? 100000 : o ? 12000 : 0; else if (n === 3) s += o === 2 ? 9000 : o ? 700 : 0; else if (n === 2) s += o === 2 ? 500 : o ? 60 : 0; else s += o === 2 ? 20 : o ? 4 : 0;
    });
    return s;
  }
  function omPick(b, c) {
    var o = c === 1 ? 2 : 1, all = [];
    for (var y = 0; y < OMN; y++) for (var x = 0; x < OMN; x++) {
      if (b[y * OMN + x]) continue;
      var near = false;
      for (var j = -2; j <= 2 && !near; j++) for (var i = -2; i <= 2; i++) if (omIn(x + i, y + j) && b[(y + j) * OMN + x + i]) { near = true; break; }
      if (!near) continue;
      var mine = omScore(b, x, y, c), his = omScore(b, x, y, o);
      all.push([mine >= 1000000 ? 1e9 : his >= 1000000 ? 1e8 : mine * 1.1 + his, x, y]);
    }
    if (!all.length) return [7, 7];
    var top = Math.max.apply(null, all.map(function (v) { return v[0]; })), best = all.filter(function (v) { return v[0] >= top * 0.97; }), p = best[Math.floor(Math.random() * best.length)];
    return [p[1], p[2]];
  }
  function omSVG(mv, ghost, gc) {
    var h = '<svg class="omsvg" viewBox="0 0 300 300">', at = function (v) { return 10 + v * 20; };
    for (var i = 0; i < OMN; i++) h += '<path class="oml" d="M10 ' + at(i) + 'H290M' + at(i) + ' 10V290"/>';
    [[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]].forEach(function (q) { h += '<circle class="omdot" cx="' + at(q[0]) + '" cy="' + at(q[1]) + '" r="2"/>'; });
    mv.forEach(function (q, i) { h += '<circle class="oms ' + (i % 2 ? 'w' : 'b') + '" cx="' + at(q[0]) + '" cy="' + at(q[1]) + '" r="8.6"/>'; });
    if (mv.length) { var l = mv[mv.length - 1]; h += '<circle class="omlast" cx="' + at(l[0]) + '" cy="' + at(l[1]) + '" r="2.6"/>'; }
    if (ghost) h += '<circle class="oms g ' + gc + '" cx="' + at(ghost[0]) + '" cy="' + at(ghost[1]) + '" r="8.6"/>';
    return h + '</svg>';
  }
  function omokBox() {
    var r = room, inf = roomInfo(r) || {};
    if (inf.group) { toast('단톡에서는 둘 수 없습니다'); return; }
    var pid = inf.pid || 'main', g = omLoad(r), ghost = null, busy = false, hov = false;
    try { hov = matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) {}
    layer.className = 'layer mid';
    layer.innerHTML = '<div class="box ombox"><div class="omhd"><h3>오목</h3><span class="omst"></span></div><div class="ombd"></div><div class="acts"><button class="btn" type="button" data-om="undo">무르기</button><button class="btn" type="button" data-om="new">새 판</button><button class="btn pri" type="button" data-om="send">결과 보내기</button></div></div>';
    layer.hidden = false;
    var box = $('.ombox', layer), bd = $('.ombd', box), stEl = $('.omst', box), bt = function (k) { return $('[data-om=' + k + ']', box); };
    var turn = function () { return (g.mv.length % 2 === 0) === (g.first === 'me') ? 'me' : 'ai'; };
    var draw = function () {
      bd.innerHTML = omSVG(g.mv, ghost, g.first === 'me' ? 'b' : 'w');
      stEl.textContent = g.done === 'me' ? '이겼습니다' : g.done === 'ai' ? '졌습니다' : g.done === 'draw' ? '비겼습니다' : turn() === 'me' ? '내 차례' : pname(pid) + ' 차례';
      bt('send').disabled = !g.done || !!g.sent;
      bt('undo').disabled = !!g.done || busy || turn() !== 'me' || g.mv.length < 2;
      bt('new').disabled = busy || !g.mv.length;
    };
    var put = function (x, y) {
      var who = turn(); g.mv.push([x, y]);
      if (omWin(omGrid(g.mv), x, y)) g.done = who; else if (g.mv.length >= OMN * OMN) g.done = 'draw';
      if (g.done) { var rc = omRec(r); rc[g.done === 'me' ? 0 : g.done === 'ai' ? 1 : 2]++; try { localStorage.setItem('omok_rec_' + r, JSON.stringify(rc)); } catch (e) {} }
      omSave(r, g);
    };
    var aiGo = function () {
      if (g.done || turn() !== 'ai') return;
      busy = true; draw();
      setTimeout(function () {
        busy = false; if (!box.isConnected) return;
        var p = omPick(omGrid(g.mv), g.mv.length % 2 ? 2 : 1); put(p[0], p[1]); haptic(); draw();
      }, 420 + Math.random() * 380);
    };
    bd.onclick = function (e) {
      if (g.done || busy || turn() !== 'me') return;
      var rc = $('svg', bd).getBoundingClientRect(), x = Math.round(((e.clientX - rc.left) / rc.width * 300 - 10) / 20), y = Math.round(((e.clientY - rc.top) / rc.height * 300 - 10) / 20);
      if (!omIn(x, y) || omGrid(g.mv)[y * OMN + x]) return;
      if (!hov && !(ghost && ghost[0] === x && ghost[1] === y)) { ghost = [x, y]; draw(); return; }
      ghost = null; put(x, y); haptic(); draw(); aiGo();
    };
    bt('undo').onclick = function () { ghost = null; g.mv.splice(-2, 2); g.undo = (g.undo || 0) + 1; omSave(r, g); draw(); };
    bt('new').onclick = function () { ghost = null; g = { mv: [], first: g.first === 'me' ? 'ai' : 'me', done: '' }; omSave(r, g); draw(); aiGo(); };
    bt('send').onclick = function () {
      var o = { res: g.done === 'me' ? 'win' : g.done === 'ai' ? 'lose' : 'draw', n: g.mv.length, first: g.first, mv: g.mv.map(function (q) { return q[0].toString(15) + q[1].toString(15); }).join('') };
      var b = omGrid(g.mv), l = g.mv[g.mv.length - 1], wc = b[l[1] * OMN + l[0]], lc = wc === 1 ? 2 : 1, lmax = 0;
      if (g.done !== 'draw') {
        OMD.forEach(function (d, i) { if (1 + omRun(b, l[0], l[1], d[0], d[1], wc)[0] + omRun(b, l[0], l[1], -d[0], -d[1], wc)[0] >= 5) o.dir = ['가로', '세로', '대각선', '대각선'][i]; });
        var lopen = 0;        // 진 쪽이 제일 길게 이은 줄 + 그 줄 끝이 몇 군데 비어 있었는지 (0이면 양쪽 다 막힌 것)
        g.mv.forEach(function (q, i) { if ((i % 2 ? 2 : 1) !== lc) return; OMD.forEach(function (d) { var f = omRun(b, q[0], q[1], d[0], d[1], lc), k = omRun(b, q[0], q[1], -d[0], -d[1], lc), n = 1 + f[0] + k[0], op = (f[1] ? 1 : 0) + (k[1] ? 1 : 0); if (n > lmax || (n === lmax && op > lopen)) { lmax = n; lopen = op; } }); });
        o.lmax = lmax; o.lopen = lopen;
      }
      if (g.undo) o.undo = g.undo;
      o.rec = omRec(r);
      g.sent = true; omSave(r, g); closeLayer(); send({ omok: o });
    };
    draw(); aiGo();
  }
  function omokHTML(m) {
    var o = m.omok || {}, mv = [];
    String(o.mv || '').replace(/(.)(.)/g, function (_, a, b) { mv.push([parseInt(a, 15), parseInt(b, 15)]); return ''; });
    mv = mv.filter(function (q) { return omIn(q[0], q[1]); });
    return '<div class="omcard" data-id="' + esc(m.id) + '"><div class="omth">' + omSVG(mv) + '</div><div class="omcap"><b>오목</b><span>' + (o.res === 'win' ? '승' : o.res === 'lose' ? '패' : '무승부') + ' · ' + (+o.n || mv.length) + '수</span></div></div>';
  }
  function moneyBox() {
    layer.className = 'layer mid';
    layer.innerHTML = '<div class="box mbox"><h3>송금</h3><div class="mamt"><input class="mi1" inputmode="numeric" autocomplete="off" placeholder="0"><span>원</span></div>'
      + '<div class="mq"><button type="button" data-q="10000">+1만</button><button type="button" data-q="50000">+5만</button><button type="button" data-q="100000">+10만</button></div>'
      + '<input class="mi2" maxlength="40" placeholder="메모"><div class="acts"><button class="btn" type="button">취소</button><button class="btn pri" type="button">보내기</button></div></div>';
    layer.hidden = false;
    var a = $('.mi1', layer), m = $('.mi2', layer), bs = layer.querySelectorAll('.acts button');
    var val = function () { return +String(a.value).replace(/[^0-9]/g, '') || 0; };
    var show = function (n) { a.value = n ? n.toLocaleString('ko-KR') : ''; };
    a.oninput = function () { show(Math.min(100000000, val())); };
    layer.querySelectorAll('[data-q]').forEach(function (b) { b.onclick = function () { show(Math.min(100000000, val() + +b.dataset.q)); haptic(); }; });
    a.focus();
    bs[0].onclick = closeLayer;
    bs[1].onclick = function () { var n = val(); if (!n) { a.focus(); return; } closeLayer(); send({ money: { amt: n, memo: m.value.trim() } }); };
  }
  function moneyHTML(m, mine) {
    var mo = m.money || {}, got = !!mo.got;
    return '<div class="money' + (got ? ' got' : '') + '" data-id="' + esc(m.id) + '"><div class="mtop"><svg viewBox="0 0 24 24"><rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M8 10l1.6 4.5L12 10l2.4 4.5L16 10M7.5 12h9"/></svg><div><b>' + won(mo.amt) + '</b>'
      + (mo.memo ? '<span>' + esc(mo.memo) + '</span>' : '') + '</div></div><div class="mbot">'
      + (mine ? (got ? '받음' : '송금') : (got ? '받기 완료' : '<button type="button" class="mget" data-get="' + esc(m.id) + '">받기</button>')) + '</div></div>';
  }
  function bigPic(el) {                     // 프사 크게 보기
    var pid = el && el.dataset && el.dataset.pid;
    if (pid && ((cfg.photo_hist || {})[pid] || []).length && pphoto(pid)) { picGallery(pid); return; }
    var im = el && el.querySelector('img'); if (!im || !im.src) return;
    var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = im.src;
    v.onclick = function () { v.remove(); }; document.body.appendChild(v);
  }
  // 지난 프사까지 넘겨 보기 (← → 키, 좌우로 밀기)
  function picGallery(pid) {
    var list = [pphoto(pid)].concat((cfg.photo_hist || {})[pid] || []).filter(Boolean), i = 0;
    var v = document.createElement('div'); v.className = 'viewer pgal';
    v.innerHTML = '<img alt=""><div class="pgn"></div><button type="button" class="pgb l" aria-label="이전"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><button type="button" class="pgb r" aria-label="다음"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>';
    var im = v.querySelector('img'), n = v.querySelector('.pgn');
    var show = function () {
      n.textContent = list.length > 1 ? (i === 0 ? '지금 프사' : '지난 프사') + '  ' + (i + 1) + ' / ' + list.length : '';
      v.querySelector('.l').hidden = i === 0; v.querySelector('.r').hidden = i >= list.length - 1;
      Core.imageURL(list[i]).then(function (u) { if (u) im.src = u; }).catch(function () {});
    };
    var go2 = function (d) { var j = i + d; if (j < 0 || j >= list.length) return; i = j; haptic(); show(); };
    var close = function () { v.remove(); document.removeEventListener('keydown', key); };
    var key = function (e) { if (e.key === 'ArrowLeft') go2(-1); else if (e.key === 'ArrowRight') go2(1); else if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    v.querySelector('.l').onclick = function (e) { e.stopPropagation(); go2(-1); };
    v.querySelector('.r').onclick = function (e) { e.stopPropagation(); go2(1); };
    v.onclick = function () { close(); };
    var sx = 0, sy = 0, moved = false;
    v.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; moved = false; }, { passive: true });
    v.addEventListener('touchmove', function (e) { var dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy; if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true; im.style.transform = Math.abs(dx) > Math.abs(dy) ? 'translateX(' + dx * 0.6 + 'px)' : 'translateY(' + dy + 'px)'; }, { passive: true });
    v.addEventListener('touchend', function (e) {
      var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; im.style.transform = '';
      if (Math.abs(dy) > 110 && Math.abs(dy) > Math.abs(dx)) { close(); return; }
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { go2(dx < 0 ? 1 : -1); }
      if (moved) e.preventDefault();
    });
    document.body.appendChild(v); show();
  }
  function openFriend(pid) {
    var box = full(''); box.parentNode.classList.add('fprof'); layer.classList.add('psheet'); layer.onclick = function (e) { if (e.target === layer) slideClose(); };
    if (!isMe(pid)) {
      var stb = document.createElement('button'); stb.type = 'button'; stb.className = 'ic pstar' + ((cfg.friend_fav || {})[pid] ? ' on' : ''); stb.setAttribute('aria-label', '즐겨찾기');
      stb.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 16.3l-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z"/></svg>';
      stb.onclick = function () { toggleFav(pid); }; $('.full .top', layer).appendChild(stb);
    }
    swipeDown(box.parentNode, null, closeLayer);
    box.innerHTML = '<div class="pcardx"><div class="av huge" data-pid="' + esc(pid) + '"></div><b></b><span></span></div>'
      + '<div class="pacts"><button type="button" data-act="chat"><svg viewBox="0 0 24 24"><path d="M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-3.5 3v-3H7a3 3 0 0 1-3-3z"/></svg><span>1:1 채팅</span></button>'

      + '<button type="button" data-act="call"><svg viewBox="0 0 24 24"><path d="M6.6 3.8h2.6l1.4 4-2 1.3a11 11 0 0 0 6.3 6.3l1.3-2 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 6a2 2 0 0 1 2-2.2z"/></svg><span>전화</span></button>'
      + '<button type="button" data-act="edit"' + (isMe(pid) ? ' class="solo"' : '') + '><svg viewBox="0 0 24 24"><path d="M4.5 19.5l1-4L15 6a2 2 0 0 1 3 3l-9.5 9.5z"/></svg><span>프로필 편집</span></button></div>';
    $('b', box).textContent = pname(pid); $('span', box).textContent = pstatus(pid);
    // 프로필 배경: 배경 사진이 있으면 그것, 없으면 프사를 흐리게 깔기
    var F = box.parentNode, bgEl = document.createElement('div'); bgEl.className = 'pbg'; F.insertBefore(bgEl, F.firstChild);
    var cv = pcover(pid), src = cv || pphoto(pid);
    F.addEventListener('click', function (e) {        // 배경 빈 곳 누르면 배경 사진 크게
      if (!cv || !bgEl.dataset.u || e.target.closest('button,.av,.pcardx,.top,.pacts')) return;
      var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = bgEl.dataset.u; v.onclick = function () { v.remove(); }; document.body.appendChild(v);
    });
    if (src) Core.imageURL(src).then(function (u) { if (u) { bgEl.dataset.u = u; bgEl.style.backgroundImage = 'url("' + u + '")'; bgEl.classList.add(cv ? 'cover' : 'blur'); F.classList.add('hasbg'); if (cv) F.classList.add('hascv'); } }).catch(function () {});
    if (isMe(pid)) { box.querySelector('[data-act=call]').remove(); var cb = box.querySelector('[data-act=chat]'); if (pid === 'me') { cb.dataset.act = 'self'; cb.querySelector('span').textContent = '나와의 채팅'; } else { cb.querySelector('span').textContent = '이 프로필로 채팅'; cb.dataset.act = 'mechat'; box.querySelector('[data-act=edit]').classList.remove('solo'); } }
    avatarHTML($('.av', box), pid);
    var pav = $('.av', box), pt = 0;
    pav.addEventListener('click', function () {      // 두 번 톡톡 → 프사 크게
      var now3 = Date.now(); if (now3 - pt > 330) { pt = now3; return; } pt = 0;
      var im = pav.querySelector('img'); if (!im) return;
      haptic(); bigPic(pav);
    });
    box.onclick = function (e) {
      if (e.target.closest('.pcardx .av')) { bigPic(e.target.closest('.av')); return; }
      var a = e.target.closest('[data-act]'); if (!a) return;
      if (a.dataset.act === 'chat' && roomEra !== 'now') { closeLayer(); openRoom(pid); }
      if (a.dataset.act === 'chat' && roomEra === 'now') a = { dataset: { act: 'now' } };        // 현대 탭이면 현대 방으로
      if (a.dataset.act === 'call') { closeLayer(); if ((wide() || pcNarrow()) && !SOLO) { popCall(pid); return; } Promise.resolve(openRoom(pid)).then(function () { SND.start(); setTimeout(function () { callFrom(pid); }, 150); }); return; }
      if (a.dataset.act === 'self') { closeLayer(); var sid = 'self'; if (groups().some(function (g) { return g.id === sid; })) openRoom(sid); else saveRooms(function (rs) { if (!rs.some(function (g) { return g.id === sid; })) rs.push({ id: sid, name: '나와의 채팅', members: ['me'], self: true }); }).then(function () { openRoom(sid); }); return; }
      if (a.dataset.act === 'mechat') { closeLayer(); setTimeout(function () { newChat({ me: pid }); }, 60); }
      if (a.dataset.act === 'now') {
        var ex = groups().find(function (g) { return g.era === 'now' && (g.members || []).length === 1 && g.members[0] === pid; });
        closeLayer();
        if (ex) openRoom(ex.id);
        else { var nid = pid + '-now'; saveRooms(function (rs) { if (!rs.some(function (g) { return g.id === nid; })) rs.push({ id: nid, name: pname(pid), members: [pid], era: 'now' }); }).then(function () { openRoom(nid); }); }
      }
      else if (a.dataset.act === 'edit') editFriend(pid);
    };
  }
  function editFriend(pid, newMe) {
    var isNew = !pid || !!newMe, id = newMe ? 'me:' + Date.now().toString(36) : (pid || ('f' + Date.now().toString(36)));
    if (newMe) pid = id;
    var pp0 = persona(pid);
    var src = isNew ? {} : pp0 ? { name: pp0.name, real: pp0.real, photo: pp0.photo, status: pp0.status, prompt: { character: pp0.info } } : pid === 'me' ? { name: cfg.user_name, real: cfg.user_real, photo: cfg.user_photo, status: cfg.user_status, prompt: { character: (cfg.prompt || {}).user } } : (pid === 'main' ? { name: cfg.ai_name, photo: cfg.ai_photo, status: cfg.status, prompt: cfg.prompt || {} }
      : (function (p) { return { name: p.ai_name, photo: p.ai_photo, status: p.status, prompt: p.prompt || {} }; })(people()[pid] || {}));
    src.prompt = src.prompt || {};
    var box = full(newMe ? '멀티프로필 추가' : isNew ? '친구 추가' : '프로필 편집');
    var hd = $('.full .top', layer), sv = document.createElement('button'); sv.type = 'button'; sv.className = 'btn pri small'; sv.textContent = '저장'; hd.appendChild(sv);
    box.innerHTML = '<div class="fedit"><div class="pfrow"><div class="av big" id="feAv"></div><div class="pfbtns"><button class="pfb" type="button" id="fePick"><svg viewBox="0 0 24 24"><path d="M4 8.5A2 2 0 0 1 6 6.5h1.8l1.2-2h6l1.2 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.2"/></svg><span>프사</span></button><button class="pfb" type="button" id="feClear" hidden><svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4"/></svg><span>기본 프사</span></button><button class="pfb" type="button" id="feCover"><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M6.5 16l3.5-4 3 3 2-2 2.5 3"/><circle cx="15.5" cy="9.5" r="1.3"/></svg><span>배경</span></button><button class="pfb" type="button" id="feCvDel" hidden><svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4"/></svg><span>기본 배경</span></button></div><input type="file" id="feCvIn" accept="image/*" hidden><input type="file" id="feIn" accept="image/*" hidden></div>'
      + '<div class="fld"><label for="feName">이름</label><input id="feName" maxlength="20"></div>'
      + (isMe(pid) ? '<div class="fld"><label for="feReal">실제 이름</label><input id="feReal" maxlength="20"></div>' : '')
      + (isMe(pid) ? '' : '<div class="fld"><label for="feNick">저장 이름</label><input id="feNick" maxlength="20"></div>')
      + '<div class="fld"><label for="feStat">상태메시지</label><input id="feStat" maxlength="60"></div>'
      + (persona(pid) ? '<div class="fld"><label for="feRel">캐릭터와의 관계</label><p>이 프로필로 대화할 때 캐릭터 설정의 관계·시대 칸 대신 들어갑니다</p><textarea id="feRel"></textarea></div>' : '')
      + (isMe(pid) ? '<div class="fld"><label for="feLook">외모 태그</label><p>캐릭터가 나를 찍은 사진이나 내 사진을 그림으로 그릴 때 들어가는 NovelAI 태그</p><textarea id="feLook"></textarea></div><div class="fld"><label for="feWear">의상 태그</label><textarea id="feWear" class="sm"></textarea></div><div class="fld"><label for="feLookX">웃을 때 태그</label><textarea id="feLookX" class="sm"></textarea></div>' : '')
      + (isMe(pid) ? '<div class="fld"><label for="feChar">내 프로필</label><p>' + (pid === 'me' ? '캐릭터들이 알고 있을 나에 대한 정보 · 다른 프로필을 안 고른 방에 들어가' : '이 프로필로 대화하는 방에만 들어가') + '</p><textarea id="feChar" class="big"></textarea></div>'
        : '<div class="fld"><label for="feChar">캐릭터 프롬프트</label><p>{ai} {user}는 이름으로 바뀜</p><textarea id="feChar" class="big"></textarea></div>'
        + '<div class="fld"><label for="feEx">말투 예시</label><textarea id="feEx"></textarea></div>'
        + '<div class="fld"><label for="feRule">절대 규칙</label><textarea id="feRule"></textarea></div>'
        + '<div class="fld"><label for="feFace">현실방 문체 지침</label><textarea id="feFace"></textarea></div>'
        + '<div class="fld"><label for="feRels">관계</label><textarea id="feRels" placeholder="이름: 관계"></textarea></div>'
        + (pid === 'main' ? '' : '<div class="fld"><label for="feWn">세계관 이름</label><input id="feWn" maxlength="20"></div><div class="fld"><label for="feWt">세계관</label><textarea id="feWt"></textarea></div><div class="fld"><label for="feWl">로어북</label><textarea id="feWl"></textarea><input type="file" id="feWf" accept=".txt,.md,text/plain" hidden><button type="button" class="ghostb" id="feWb">파일에서 불러오기</button></div>')
        + '<div class="fld"><label for="feMn">수치 이름</label><input id="feMn" maxlength="16"></div><div class="fld"><label for="feMs">동기화율</label><input id="feMs" type="number" inputmode="numeric" min="0" max="100"></div><div class="fld"><label for="feMi">상태창 정보</label><textarea id="feMi"></textarea></div><div class="fld"><label for="feMr">수치 규칙</label><textarea id="feMr"></textarea></div><label class="sw">채팅방 전용 화면<input type="checkbox" id="feMk"></label>'
        + ((cfg.nai_styles || []).length ? '<div class="fld"><label for="feSt">그림체</label><select id="feSt">' + stOpts(cfg.nai_styles, isNew ? '' : pid === 'main' ? cfg.nai_pick_main : (people()[pid] || {}).nai_pick, '설정 따라가기') + '</select></div>' : '')
        + '<div class="fld"><label for="feLook">외모 태그</label><p>사진을 그림으로 그릴 때 본인이 나오면 들어가는 NovelAI 태그</p><textarea id="feLook"></textarea></div><div class="fld"><label for="feWear">의상 태그</label><textarea id="feWear" class="sm"></textarea></div><div class="fld"><label for="feLookX">웃을 때 태그</label><textarea id="feLookX" class="sm"></textarea></div>')
      + (!isNew && pid !== 'main' && pid !== 'me' ? '<div class="btns"><button class="btn del" type="button" id="feDel">' + (persona(pid) ? '멀티프로필 삭제' : '친구 삭제') + '</button></div>' : '') + '</div>';
    $('#feName').value = src.name || ''; if ($('#feReal')) $('#feReal').value = src.real || ''; if ($('#feNick')) $('#feNick').value = isNew ? '' : pnick(pid); $('#feStat').value = src.status || '';
    $('#feChar').value = src.prompt.character || ''; if ($('#feEx')) { $('#feEx').value = src.prompt.examples || ''; $('#feRule').value = src.prompt.rules || ''; $('#feFace').value = src.prompt.face || FACE_DEF[src.name || ''] || ''; } if ($('#feRels')) $('#feRels').value = src.prompt.rels != null ? src.prompt.rels : (REL_DEF[id] || '');
    if ($('#feLook')) $('#feLook').value = isNew ? '' : (pid === 'me' ? cfg.user_look : persona(pid) ? persona(pid).look : pid === 'main' ? cfg.nai_look : (people()[pid] || {}).nai_look) || '';
    if ($('#feMn')) { var mo = isNew ? {} : pid === 'main' ? cfg : people()[pid] || {}; $('#feMn').value = mo.mt_name || ''; $('#feMr').value = mo.mt_rule || ''; $('#feMs').value = arkSync(mo); $('#feMi').value = mo.mt_info || ''; $('#feMk').checked = mo.mt_skin !== 'off'; }
    if ($('#feWn')) {
      var wName = isNew ? '' : (people()[pid] || {}).world || ''; $('#feWn').value = wName; $('#feWt').value = (cfg.worlds || {})[wName] || ''; $('#feWl').value = (cfg.lore || {})[wName] || '';
      $('#feWb').onclick = function () { $('#feWf').click(); };
      $('#feWf').onchange = function () { var f = this.files[0], el = this; if (!f) return; f.text().then(function (t) { el.value = ''; t = t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim(); var n = loreN(t); if (!n) { toast('로어북 형식이 아닙니다'); return; } $('#feWl').value = t; toast('항목 ' + n + '개를 불러왔습니다'); }).catch(fail); };
      $('#feWn').onchange = function () { var t = (cfg.worlds || {})[this.value.trim()]; if (t) { $('#feWt').value = t; grow($('#feWt')); } var l = (cfg.lore || {})[this.value.trim()]; if (l) $('#feWl').value = l; };      // 이미 있는 세계관 이름이면 내용을 불러옴
    }
    if ($('#feRel')) $('#feRel').value = isNew ? '' : ((persona(pid) || {}).rel || '');
    if ($('#feWear')) $('#feWear').value = isNew ? '' : (pid === 'me' ? cfg.user_wear : persona(pid) ? persona(pid).wear : pid === 'main' ? cfg.nai_wear : (people()[pid] || {}).nai_wear) || '';
    if ($('#feLookX')) $('#feLookX').value = isNew ? '' : (pid === 'me' ? cfg.user_lookx : persona(pid) ? persona(pid).lookx : pid === 'main' ? cfg.nai_lookx : (people()[pid] || {}).nai_lookx) || '';
    var photo = src.photo || '', av = $('#feAv'), clr = $('#feClear');
    var defAv = function () {     // 프사 없을 때: 카톡 테마 기본 프사, 없으면 이름 첫 글자
      av.innerHTML = ''; av.classList.remove('kdef', 'cdef'); clr.hidden = !photo;
      var dps = ktheme && ktheme.main && ktheme.main.profiles;
      if (dps && dps.length) { var h = 0, k = id; for (var q = 0; q < k.length; q++) h = (h * 31 + k.charCodeAt(q)) | 0; av.classList.add('kdef'); var di = new Image(); di.src = dps[Math.abs(h) % dps.length]; av.appendChild(di); }
      else cherryAv(av);
    };
    defAv();
    if (photo) Core.imageURL(photo).then(function (u) { if (u) { av.textContent = ''; av.classList.remove('kdef', 'cdef'); var i = new Image(); i.src = u; av.appendChild(i); } }).catch(function () {});
    clr.onclick = function () { photo = ''; defAv(); };
    var cover = isNew ? '' : (pcover(pid) || '');
    $('#feCover span').textContent = '배경';
    var cvDel = $('#feCvDel'); cvDel.hidden = !cover;
    $('#feCover').onclick = function () { $('#feCvIn').click(); };      // 메뉴를 띄우면 편집 화면이 닫혀서, 바로 고르기 + 없애기 버튼 따로
    cvDel.onclick = function () { cover = ''; cvDel.hidden = true; toast('저장하면 없어집니다'); };

    $('#feCvIn').onchange = async function () {
      var f = this.files[0]; this.value = ''; if (!f) return; toast('사진 올리는 중입니다');
      try { var up = await Core.uploadImage(f, 'cover'); cover = up.path; if ($('#feCvDel')) $('#feCvDel').hidden = false;  toast('저장하면 바뀝니다'); } catch (err) { fail(err); }
    };
    box.querySelectorAll('textarea').forEach(function (t) { grow(t); t.oninput = function () { grow(t); }; });
    $('#feName').oninput = function () { if (!photo) defAv(); };
    $('#fePick').onclick = function () { $('#feIn').click(); };
    $('#feIn').onchange = async function () {
      var f = this.files[0]; this.value = ''; if (!f) return;
      f = await cropPic(f); if (!f) return; toast('사진 올리는 중입니다');
      try { var up = await Core.uploadImage(f, 'profile'); photo = up.path; av.classList.remove('kdef', 'cdef'); av.innerHTML = '<img alt="">'; av.firstChild.src = up.url; clr.hidden = false; } catch (err) { fail(err); }
    };
    if ($('#feDel')) $('#feDel').onclick = async function () {
      if (!(await ask(pname(pid) + (persona(pid) ? ' 프로필을 지우시겠습니까?' : ' 친구를 지우시겠습니까?'), persona(pid) ? '이 프로필을 쓰던 방은 기본 프로필로 돌아갑니다.' : '대화 기록은 저장소에 남습니다.', '삭제', true))) return;
      try { cfg = await Core.modifyJSON(CFG, {}, function (d) { if (persona(pid)) set(d, 'personas.' + pid.slice(3) + '.removed', true); else set(d, 'people.' + pid + '.removed', true); return d; }, '친구 삭제'); closeLayer(); afterFriends(); toast('지웠습니다'); } catch (err) { fail(err); }
    };
    sv.onclick = async function () {
      var name = $('#feName').value.trim(); if (!name) { toast('이름을 넣어 주세요'); $('#feName').focus(); return; }
      var vals = { name: name, status: $('#feStat').value.trim(), photo: photo, character: $('#feChar').value };
      if ($('#feNick')) vals.nick = $('#feNick').value.trim();
      if ($('#feReal')) vals.real = $('#feReal').value.trim();
      vals.cover = cover;
      if ($('#feLook')) vals.look = $('#feLook').value.trim();
      if ($('#feLookX')) vals.lookx = $('#feLookX').value.trim();
      if ($('#feMn')) { vals.mtn = $('#feMn').value.trim(); vals.mtr = $('#feMr').value.trim(); vals.mts = $('#feMs').value.trim(); vals.mti = $('#feMi').value.trim(); vals.mtk = $('#feMk').checked ? '' : 'off'; }
      if ($('#feSt')) vals.pick = $('#feSt').value;
      if ($('#feWear')) vals.wear = $('#feWear').value.trim();
      if ($('#feRel')) vals.rel = $('#feRel').value.trim();
      if ($('#feEx')) { vals.examples = $('#feEx').value; vals.rules = $('#feRule').value; vals.face = $('#feFace').value; } if ($('#feRels')) vals.rels = $('#feRels').value.trim();
      var wn = $('#feWn') ? $('#feWn').value.trim() : '', wt = $('#feWt') ? $('#feWt').value.trim() : '', wl = $('#feWl') ? $('#feWl').value.trim() : '';
      if ((wt || wl) && !wn) { toast('세계관 이름을 넣어 주세요'); $('#feWn').focus(); return; }
      if ($('#feWn')) vals.world = wn;
      sv.disabled = true;
      try {
        cfg = await Core.modifyJSON(CFG, {}, function (d) {
          if (wn) { d.worlds = d.worlds || {}; d.worlds[wn] = wt; d.lore = d.lore || {}; if (wl) d.lore[wn] = wl; else delete d.lore[wn]; }
          var oldP = fkey(id, 'photo').split('.').reduce(function (o, k) { return o && o[k]; }, d);
          if (oldP && oldP !== vals.photo) {          // 바꾸기 전 프사는 기록으로
            d.photo_hist = d.photo_hist || {}; var hl = (d.photo_hist[id] || []).filter(function (x) { return x !== oldP && x !== vals.photo; });
            hl.unshift(oldP); d.photo_hist[id] = hl.slice(0, 30);
          }
          Object.keys(vals).forEach(function (k) { set(d, fkey(id, k), vals[k]); });
          if (id !== 'main' && !isMe(id) && d.people && d.people[id]) delete d.people[id].removed;
          if (persona(id) !== null && d.personas && d.personas[id.slice(3)]) delete d.personas[id.slice(3)].removed;
          return d;
        }, isNew ? '친구 추가' : '프로필 수정');
        afterFriends(); toast(isNew ? '추가했습니다' : '저장했습니다');
        if (isNew) { isNew = false; var tt = $('.full .top .ttl', layer); if (tt) tt.textContent = '프로필 편집'; }
        sv.disabled = false;
      } catch (err) { sv.disabled = false; fail(err); }
    };
  }
  function afterFriends() { renderFriends(); renderRooms(); renderHead(); renderChat(); if (!dirty) renderSettings(); else if ($('#meAv')) avatarHTML($('#meAv'), 'me'); }

  // ------------------------------------------------------------ 방 목록
  var previewAt = 0;
  async function loadPreviews() {
    if (Date.now() - previewAt < 15000) return; previewAt = Date.now();
    var list = roomList().filter(function (x) { return x.id !== 'main'; });
    await Promise.all(list.map(function (x) {
      return Core.readJSON(RP(x.id), EMPTY()).then(function (r) { if (!busyR[x.id]) { setStore(x.id, r.data); catchUp(x.id); } }).catch(function () {});
    }));
    if (curTab === 'vRooms' || curTab === 'vFace') renderRooms(); else badges();
  }
  function lastOf(r) { var c = (stores[r] || {}).chat || []; for (var i = c.length - 1; i >= 0; i--) { if (c[i].hid) continue; if (c[i].callEnd) return c[i]; if (c[i].call) continue; var t = vis(c[i].text); if (t || c[i].img || c[i].money || c[i].sticker) return c[i]; } return null; }
  // 안 읽은 메시지 수: 방마다 마지막으로 본 시각을 기기에 저장
  var readAt = {}; try { readAt = JSON.parse(localStorage.getItem('cherry_read') || '{}') || {}; } catch (e) {}
  window.addEventListener('storage', function (e) {      // 다른 창(따로 연 채팅방)에서 읽으면 여기도 반영
    if (e.key !== 'cherry_read') return;
    try { readAt = JSON.parse(e.newValue || '{}') || {}; } catch (er) {}
    if (typeof renderRooms === 'function') renderRooms();
  });
  function saveRead() { try { var o = JSON.parse(localStorage.getItem('cherry_read') || '{}') || {}; Object.keys(o).forEach(function (k) { if (!readAt[k] || o[k] > readAt[k]) readAt[k] = o[k]; }); localStorage.setItem('cherry_read', JSON.stringify(readAt)); } catch (e) {} }
  function lastAt(r) { var c = (stores[r] || {}).chat || []; return c.length ? c[c.length - 1].at : ''; }
  // 읽음 표시를 기기끼리 맞추기: 폰에서 읽은 방은 컴 · 다른 브라우저에서도 읽은 걸로 (data/read.json)
  var READ = 'data/read.json', readSent = {}, readT = 0;
  function pushRead() {
    clearTimeout(readT);
    readT = setTimeout(function () {
      var nw = Object.keys(readAt).filter(function (k) { return readAt[k] && (!readSent[k] || readAt[k] > readSent[k]); }); if (!nw.length || !ready) return;
      Core.modifyJSON(READ, {}, function (d) { nw.forEach(function (k) { if (!d[k] || readAt[k] > d[k]) d[k] = readAt[k]; }); return d; }, '읽음').then(function (d) { Object.keys(d || {}).forEach(function (k) { readSent[k] = d[k]; }); }).catch(function () {});
    }, 4000);
  }
  async function pullRead() {
    try {
      var d = ((await Core.readJSON(READ, {})) || {}).data || {}, ch = false;
      Object.keys(d).forEach(function (k) { readSent[k] = d[k]; if (!readAt[k] || d[k] > readAt[k]) { readAt[k] = d[k]; ch = true; } });
      if (!ch) return;
      saveRead(); if (typeof renderRooms === 'function') renderRooms(); badges();
      navigator.serviceWorker.getRegistration().then(function (reg) { if (reg && reg.getNotifications) reg.getNotifications().then(function (ns) { ns.forEach(function (n) { var r = (n.data || {}).room; if (r && d[r] && (!n.timestamp || new Date(d[r]).getTime() >= n.timestamp - 60000)) n.close(); }); }); }).catch(function () {});      // 다른 기기에서 읽은 방 알림은 걷어내기
    } catch (e) {}
  }
  function unreadOf(r) {
    var c = (stores[r] || {}).chat; if (!c || !c.length) return 0;
    if (readAt[r] === undefined) { readAt[r] = lastAt(r); saveRead(); return 0; }
    var n = 0; for (var i = c.length - 1; i >= 0 && c[i].at > readAt[r]; i--) if (c[i].from === 'ai' && (vis(c[i].text) || c[i].img || c[i].money || c[i].sticker)) n++;
    return n;
  }
  function markRead(r) {
    var a = lastAt(r); if (a && readAt[r] !== a) { readAt[r] = a; saveRead(); pushRead(); } badges();
    try { navigator.serviceWorker.getRegistration().then(function (reg) { if (reg && reg.getNotifications) reg.getNotifications().then(function (ns) { ns.forEach(function (n) { if ((n.data || {}).room === r) n.close(); }); }); }).catch(function () {}); } catch (e) {}
  }
  function badges() {
    var tot = 0, nC = 0, nF = 0, mu = cfg.room_mute || {};
    roomList().forEach(function (x) { if (mu[x.id] || !listed(x)) return; var n = unreadOf(x.id); if (x.face) nF += n; else nC += n; });   // 목록에 보이는 방만
    tot = nC + nF;
    [['vRooms', nC], ['vFace', nF]].forEach(function (p) {          // 채팅 탭, 현실 탭 따로
      var tb = document.querySelector('#tabs button[data-tab=' + p[0] + ']'), bd = tb && tb.querySelector('.tbadge');
      if (tb && !bd) { bd = document.createElement('i'); bd.className = 'tbadge'; tb.appendChild(bd); }
      if (bd) { bd.textContent = p[1] > 99 ? '99+' : p[1]; bd.hidden = !p[1]; }
    });
    try { if (navigator.setAppBadge) { if (tot) navigator.setAppBadge(tot); else navigator.clearAppBadge(); } } catch (e) {}
  }
  function made(id) { var m = /^r([0-9a-z]+)$/.exec(id); var n = m ? parseInt(m[1], 36) : 0; return n > 1.5e12 && n < 4e12 ? n : 0; }   // 만든 시각 (새 채팅 방)
  function lockedRoom(r) { return hidRoom(r); }
  function hidRoom(r) {        // 숨긴 친구와의 1:1 방 (단톡은 전원이 숨긴 친구일 때만)
    var hd = cfg.friend_hide || {}, x = roomInfo(r); if (x.self) return false;
    if (x.group) { var g = groups().find(function (y) { return y.id === r; }), ms = (g && g.members) || []; return ms.length > 0 && ms.every(function (k) { return hd[k]; }); }
    return !!hd[x.pid];
  }
  function lockSay() { toast('숨긴 친구입니다'); }
  function listed(x) {        // 대화한 적 없는 기본 방은 숨김 (만든 방, 고정한 방, 메인은 항상)
    if (lockedRoom(x.id)) return false;
    var lf = (cfg.room_left || {})[x.id]; if (lf) { var lm = lastOf(x.id); if (!lm || lm.at <= lf) return false; }      // 나간 방: 새 말이 오면 다시
    if (x.id === 'main' || (x.custom && made(x.id)) || (cfg.room_pin || []).indexOf(x.id) >= 0) return true;
    var st = stores[x.id]; return !!(st && (st.chat || []).length);
  }
  var roomEra = ''; try { roomEra = localStorage.getItem('room_era') || ''; } catch (e) {}
  function eraBars() {        // 채팅 · 현실 목록 위: 2004 / 현대
    ['vRooms', 'vFace'].forEach(function (vid) {
      var V = document.getElementById(vid); if (!V) return; var bar = V.querySelector('.erabar');
      if (!bar) { bar = document.createElement('div'); bar.className = 'erabar'; bar.innerHTML = '<button type="button" data-era="">2004</button><button type="button" data-era="now">현대</button>'; V.querySelector('.top').after(bar);
        bar.onclick = function (e) { var b = e.target.closest('[data-era]'); if (!b) return; if (b.dataset.era !== roomEra) haptic(); setEra(b.dataset.era, b.dataset.era === 'now' ? -1 : 1); }; }
      var face = vid === 'vFace', other = roomList().filter(function (x) { return !!x.face === face && listed(x) && (x.era === 'now' ? 'now' : '') !== roomEra && unreadOf(x.id) > 0; }).length;
      bar.querySelectorAll('[data-era]').forEach(function (b) { b.classList.toggle('on', b.dataset.era === roomEra); b.classList.toggle('dot', b.dataset.era !== roomEra && other > 0); });
    });
  }
  function setEra(e, dir) {
    if (e === roomEra) return; roomEra = e; try { localStorage.setItem('room_era', roomEra); } catch (er) {} renderRooms();
    if (dir) ['roomList', 'faceList'].forEach(function (id) { var L = document.getElementById(id); if (!L) return; L.style.transition = 'none'; L.style.transform = 'translateX(' + (dir > 0 ? -1 : 1) * L.offsetWidth * 0.35 + 'px)'; L.style.opacity = '0'; void L.offsetWidth; L.style.transition = 'transform .24s cubic-bezier(.2,.8,.3,1),opacity .24s'; L.style.transform = ''; L.style.opacity = ''; });
  }
  ['vRooms', 'vFace'].forEach(function (vid) {        // 목록 빈 곳 · 탭 줄을 손가락 따라 끌어서 2004 / 현대
    var V = document.getElementById(vid), L = V && V.querySelector('.scroll'), sx = 0, sy = 0, dx = 0, on = false, lock = ''; if (!V || !L) return;
    V.addEventListener('touchstart', function (e) { on = false; if (e.touches.length !== 1 || e.target.closest('.rwrap,.room,.rsbar,input,.top')) return; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; lock = ''; on = true; V.addEventListener('touchmove', mv, { passive: false }); }, { passive: true });
    var mv = function (e) {
      if (!on) return;
      var mx = e.touches[0].clientX - sx, my = e.touches[0].clientY - sy;
      if (!lock) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'; }
      if (lock !== 'x') return;
      e.preventDefault();
      var can = mx < 0 ? roomEra !== 'now' : roomEra === 'now';
      dx = can ? mx : mx * 0.2;
      L.style.transition = 'none'; L.style.transform = 'translateX(' + dx + 'px)'; L.style.opacity = can ? String(1 - Math.min(0.6, Math.abs(dx) / L.offsetWidth)) : '';
    };
    var end = function () {
      V.removeEventListener('touchmove', mv);
      if (!on) return; on = false; if (lock !== 'x') return;
      var w = L.offsetWidth, can = dx < 0 ? roomEra !== 'now' : roomEra === 'now';
      if (can && Math.abs(dx) > Math.min(90, w * 0.25)) {
        var to = dx < 0 ? 'now' : '', dir = dx < 0 ? -1 : 1; haptic();
        L.style.transition = 'transform .16s ease-in,opacity .16s'; L.style.transform = 'translateX(' + dir * w * 0.6 + 'px)'; L.style.opacity = '0';
        setTimeout(function () { setEra(to, dir); }, 150);
      } else { L.style.transition = 'transform .25s cubic-bezier(.2,1.2,.4,1),opacity .25s'; L.style.transform = ''; L.style.opacity = ''; }
    };
    V.addEventListener('touchend', end); V.addEventListener('touchcancel', end);
  });
  var rsq = {};
  document.addEventListener('click', function (e) {        // 채팅 · 현실 목록 검색
    var b = e.target.closest('[data-rs]'); if (!b) return;
    var L = document.getElementById(b.dataset.rs), bar = L && L.previousElementSibling && L.previousElementSibling.classList.contains('rsbar') ? L.previousElementSibling : null;
    if (bar) { bar.remove(); rsq[L.id] = ''; renderRooms(); return; }
    bar = document.createElement('div'); bar.className = 'rsbar'; bar.innerHTML = '<input type="text" enterkeyhint="search" placeholder="방 이름, 대화 내용" autocomplete="off">';
    L.before(bar); var ip = bar.firstChild; ip.focus();
    ip.oninput = function () { rsq[L.id] = ip.value; renderRooms(); };
    ip.onkeydown = function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); bar.remove(); rsq[L.id] = ''; renderRooms(); } };
  });
  function renderRooms() { try { eraBars(); } catch (e) {} fillRooms($('#roomList'), false); fillRooms($('#faceList'), true); }
  function fillRooms(L, face) {
    if (!L) return;
    var pins = cfg.room_pin || [], favs = cfg.room_fav || {}, mutes = cfg.room_mute || {};
    var q = (rsq[L.id] || '').trim().toLowerCase();
    var hit = function (x) {        // 검색: 방 이름 · 대화 내용
      if (!q) return true; if (String(x.name || '').toLowerCase().indexOf(q) >= 0) return true;
      var ch = (stores[x.id] && stores[x.id].chat) || []; if (!ch.length) { var l0 = lastOf(x.id); ch = l0 ? [l0] : []; }
      return ch.some(function (m) { return String(m.text || '').toLowerCase().indexOf(q) >= 0; });
    };
    var list = roomList().filter(function (x) { return !!x.face === face && listed(x) && hit(x) && (x.self || (x.era === 'now' ? 'now' : '') === roomEra); }).map(function (x, i) { var l = lastOf(x.id), t = l ? Date.parse(l.at) || 0 : 0; return { x: x, i: i, t: Math.max(t, made(x.id)), pin: pins.indexOf(x.id) }; });
    list.sort(function (a, b) {          // 고정한 방 먼저, 그다음 최근에 대화했거나 만든 순
      if ((a.pin >= 0) !== (b.pin >= 0)) return a.pin >= 0 ? -1 : 1;
      if (a.pin >= 0) return a.pin - b.pin;
      if (a.t !== b.t) return b.t - a.t;
      return a.i - b.i;
    });
    L.innerHTML = list.map(function (o) { return o.x; }).map(function (x) {
      var m = lastOf(x.id), t = m ? (m.callEnd ? '음성통화' + (m.callEnd.sec ? ' ' + mmss(m.callEnd.sec) : '') : vis(m.text).replace(SHARE_RE, function (_, k) { return k; }).replace(/\*/g, '').replace(/\s+/g, ' ').trim() || (m.ark ? arkLabel(m.ark, x.id) : m.omok ? '오목' : m.money ? '송금 ' + won(m.money.amt) : m.sticker ? '이모티콘' : '사진')) : '';
      if (m && x.group && m.from === 'ai' && m.who) t = pname(m.who) + ': ' + t;
      var pics = x.group ? '<div class="gav">' + x.members.slice(0, 2).map(function (pid) { return '<div class="av" data-pid="' + esc(pid) + '"></div>'; }).join('') + '</div>' : '<div class="av" data-pid="' + esc(x.pid) + '"></div>';
      var pinOn = pins.indexOf(x.id) >= 0, favOn = !!favs[x.id], muteOn = !!mutes[x.id];
      var acts = '<div class="racts l"><button type="button" data-ra="fav" class="' + (favOn ? 'on' : '') + '" aria-label="즐겨찾기"><svg viewBox="0 0 24 24">' + RICON.star + '</svg></button>'
        + '<button type="button" data-ra="mute" class="' + (muteOn ? 'on' : '') + '" aria-label="알림"><svg viewBox="0 0 24 24">' + (muteOn ? RICON.bell : RICON.belloff) + '</svg></button>'
        + '<button type="button" data-ra="pin" class="' + (pinOn ? 'on' : '') + '" aria-label="고정"><svg viewBox="0 0 24 24">' + RICON.pin + '</svg></button></div>'
        + '<div class="racts r"><button type="button" data-ra="read" class="rd">읽음</button>' + (x.custom ? '<button type="button" data-ra="leave" class="lv">나가기</button>' : '') + '</div>';
      return '<div class="rwrap" data-rw="' + esc(x.id) + '">' + acts + '<button class="room' + (pinOn ? ' pinned' : '') + (x.id === room ? ' cur' : '') + '" type="button" data-room="' + esc(x.id) + '">' + pics + '<div class="rt"><b>' + esc(x.name) + (x.group ? '<small>' + (x.members.length + 1) + '</small>' : '') + (x.face && !face ? '<em class="etag ftag">현실</em>' : '')
        + (favOn ? '<svg class="rmark" viewBox="0 0 24 24">' + RICON.star + '</svg>' : '') + (muteOn ? '<svg class="rmark" viewBox="0 0 24 24">' + RICON.belloff + '</svg>' : '') + (pinOn ? '<svg class="rmark" viewBox="0 0 24 24">' + RICON.pin + '</svg>' : '') + '</b><span>' + esc(t) + '</span></div>'
        + '<div class="rside">' + (m ? '<span class="rtm">' + (busyR[x.id] ? '<i class="rdot"></i>' : '') + '<time>' + (dayOf(m.at) === stamp().slice(0, 10) ? timeLabel(m.at) : (+m.at.slice(5, 7)) + '월 ' + (+m.at.slice(8, 10)) + '일') + '</time></span>' : '')
        + (function () { var n = unreadOf(x.id); return n ? '<i class="ucnt' + (muteOn ? ' mute' : '') + '">' + (n > 99 ? '99+' : n) + '</i>' : ''; })() + '</div>' + (busyR[x.id] && !m ? '<i class="rdot"></i>' : '') + '</button></div>';
    }).join('') || (q ? '<p class="rsnone">검색 결과가 없습니다</p>' : face ? '<div class="empty" style="margin:40px auto"></div>' : '');
    badges();
    L.querySelectorAll('.av[data-pid]').forEach(function (el) { avatarHTML(el, el.dataset.pid); });
  }
  // 대면 탭: 누르면 열기, 꾹 누르거나 우클릭하면 방 메뉴
  (function () {
    var F = $('#faceList'); if (!F) return; var fp = null, fl = false;
    F.addEventListener('click', function (e) { var b = e.target.closest('[data-room]'); if (!b) return; if (fl) { fl = false; return; } if (rwSwiped) return; if (openRw) { closeRw(); return; } if (pcNarrow()) { document.querySelectorAll('[data-room].sel').forEach(function (x) { x.classList.remove('sel'); }); b.classList.add('sel'); return; } openRoom(b.dataset.room); });      // PC 작은 창: 한 번 누르면 고르기, 두 번 눌러야 열림
    F.addEventListener('pointerdown', function (e) { var b = e.target.closest('[data-room]'); if (!b) return; fl = false; if (PC) return; fp = setTimeout(function () { fp = null; fl = true; haptic(); roomMenu(b.dataset.room, b); }, 450); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { F.addEventListener(ev, function () { clearTimeout(fp); fp = null; }); });
    var fpx = 0, fpy = 0; F.addEventListener('pointerdown', function (e) { fpx = e.clientX; fpy = e.clientY; }, true); F.addEventListener('pointermove', function (e) { if (fp && Math.abs(e.clientX - fpx) + Math.abs(e.clientY - fpy) > 10) { clearTimeout(fp); fp = null; } });      // 밀면 꾹 누르기 취소
    F.addEventListener('contextmenu', function (e) { var b = e.target.closest('[data-room]'); if (b) { e.preventDefault(); clearTimeout(fp); fl = true; roomMenu(b.dataset.room, b); } });
    $('#bFaceNew') && ($('#bFaceNew').onclick = function () { newChat({ face: true }); });
  })();
  var RICON = {
    star: '<path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 16.3l-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z"/>',
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z"/><path d="M10 20.5h4"/>',
    belloff: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 8.6-4.5M17.5 11v5.5l1.5 1.5H5"/><path d="M10 20.5h4M4 4l16 16"/>',
    pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/>'
  };
  // 채팅 목록 옆으로 밀기: 오른쪽으로 → 즐겨찾기·알림·고정, 왼쪽으로 → 읽음·나가기
  var openRw = null, rwSwiped = false;
  function closeRw(except) { document.querySelectorAll('.rwrap.sw .room').forEach(function (b) { if (b !== except) { b.style.transition = 'transform .25s cubic-bezier(.2,.9,.3,1.1)'; b.style.transform = ''; var w = b.parentNode; setTimeout(function () { if (!b.style.transform) w.classList.remove('sw'); }, 270); } }); if (!except) openRw = null; }
  ['roomList', 'faceList'].forEach(function (lid, li) {        // 채팅 · 현실 목록: 옆으로 밀면 즐겨찾기 · 알림 · 고정 / 읽음 · 나가기
    var L = $('#' + lid), sx = 0, sy = 0, dx = 0, base = 0, on = false, lock = '', btn = null, t0 = 0; if (!L) return;
    L.addEventListener('touchstart', function (e) {
      var b = e.target.closest('.room'); if (!b || e.touches.length !== 1) return;
      if (e.target.closest('.racts')) return;
      btn = b; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; on = true; lock = ''; t0 = Date.now();
      var m = /translateX\((-?[\d.]+)px\)/.exec(b.style.transform || ''); base = m ? +m[1] : 0;
    }, { passive: true });
    L.addEventListener('touchmove', function (e) {
      if (!on) return;
      var mx = e.touches[0].clientX - sx, my = e.touches[0].clientY - sy;
      if (!lock) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'; if (lock === 'x') { clearTimeout(roomPress); roomPress = null; btn.classList.remove('pressing'); closeRw(btn); btn.parentNode.classList.add('sw'); } }
      if (lock !== 'x') return;
      e.preventDefault();
      var w = btn.parentNode, lw = w.querySelector('.racts.l').offsetWidth, rw = w.querySelector('.racts.r').offsetWidth, x = base + mx;
      if (x > lw) x = lw + (x - lw) * 0.25; if (x < -rw) x = -rw + (x + rw) * 0.25;
      dx = x; btn.style.transition = 'none'; btn.style.transform = 'translateX(' + x + 'px)';
    }, { passive: false });
    function end() {
      if (!on) return; on = false; if (lock !== 'x') return;
      rwSwiped = true; setTimeout(function () { rwSwiped = false; }, 350);
      var w = btn.parentNode, lw = w.querySelector('.racts.l').offsetWidth, rw = w.querySelector('.racts.r').offsetWidth, v = (dx - base) / Math.max(1, Date.now() - t0);
      var to = 0;
      if (dx > lw * 0.4 || v > 0.5 && dx > 0) to = lw;
      if (dx < -rw * 0.4 || v < -0.5 && dx < 0) to = -rw;
      btn.style.transition = 'transform .32s cubic-bezier(.2,1.2,.4,1)'; btn.style.transform = to ? 'translateX(' + to + 'px)' : '';
      openRw = to ? btn : null; if (to) haptic(); else setTimeout(function () { if (!btn.style.transform) w.classList.remove('sw'); }, 330);
    }
    L.addEventListener('touchend', end); L.addEventListener('touchcancel', end);
    if (!li) document.addEventListener('touchstart', function (e) { if (openRw && !e.target.closest('.rwrap')) closeRw(); }, { passive: true });
    L.addEventListener('click', async function (e) {
      var a = e.target.closest('[data-ra]'); if (!a) return;
      e.stopPropagation();
      var r = a.closest('.rwrap').dataset.rw, k = a.dataset.ra; haptic(); closeRw();
      if (k === 'read') { readAt[r] = lastAt(r); saveRead(); renderRooms(); return; }
      if (k === 'leave') { var x = roomInfo(r); if (!(await ask(x.name + ' 방에서 나가시겠습니까?', '목록에서만 빠지고 대화 기록은 저장소에 남습니다.', '나가기', true))) return; saveRooms(function (rs) { return rs.filter(function (g) { return g.id !== r; }); }); return; }
      try {
        cfg = await Core.modifyJSON(CFG, {}, function (d) {
          if (k === 'pin') { var p2 = (d.room_pin || []).filter(function (y) { return y !== r; }); if ((cfg.room_pin || []).indexOf(r) < 0) p2.unshift(r); d.room_pin = p2; }
          if (k === 'fav') { d.room_fav = d.room_fav || {}; if (d.room_fav[r]) delete d.room_fav[r]; else d.room_fav[r] = true; }
          if (k === 'mute') { d.room_mute = d.room_mute || {}; if (d.room_mute[r]) delete d.room_mute[r]; else d.room_mute[r] = true; }
          return d;
        }, '채팅 목록');
        renderRooms();
        toast(k === 'pin' ? ((cfg.room_pin || []).indexOf(r) >= 0 ? '위에 고정했습니다' : '고정 풀었습니다') : k === 'fav' ? ((cfg.room_fav || {})[r] ? '즐겨찾기 했습니다' : '즐겨찾기 뺐습니다') : ((cfg.room_mute || {})[r] ? '알림 껐습니다' : '알림 켰습니다'));
      } catch (err) { fail(err); }
    }, true);
  });
  var roomPress = null, roomLong = false;
  $('#roomList').addEventListener('click', function (e) { var b = e.target.closest('[data-room]'); if (!b) return; if (roomLong) { roomLong = false; return; } if (rwSwiped) return; if (openRw) { closeRw(); return; } if (pcNarrow()) { document.querySelectorAll('[data-room].sel').forEach(function (x) { x.classList.remove('sel'); }); b.classList.add('sel'); return; } openRoom(b.dataset.room); });      // PC 작은 창: 한 번 누르면 고르기, 두 번 눌러야 열림
  $('#roomList').addEventListener('pointerdown', function (e) {
    var b = e.target.closest('[data-room]'); if (!b) return; roomLong = false; if (PC) return;
    b.classList.add('pressing');
    roomPress = setTimeout(function () { roomPress = null; roomLong = true; b.classList.remove('pressing'); haptic(); roomMenu(b.dataset.room, b); }, 450);
  });
  ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(function (ev) { $('#roomList').addEventListener(ev, function (e) { if (ev === 'pointermove' && Math.abs(e.movementY || 0) < 4) return; clearTimeout(roomPress); roomPress = null; $('#roomList').querySelectorAll('.pressing').forEach(function (x) { x.classList.remove('pressing'); }); }); });
  $('#roomList').addEventListener('contextmenu', function (e) { var b = e.target.closest('[data-room]'); if (b) { e.preventDefault(); clearTimeout(roomPress); roomLong = true; b.classList.remove('pressing'); roomMenu(b.dataset.room, b); } });
  function roomMenu(r, el) {
    var x = roomInfo(r), pinOn = (cfg.room_pin || []).indexOf(r) >= 0, items = [{ label: pinOn ? '상단 고정 해제' : '상단 고정', icon: 'pin', run: async function () {
      try {
        cfg = await Core.modifyJSON(CFG, {}, function (d) { var p2 = (d.room_pin || []).filter(function (y) { return y !== r; }); if (!pinOn) p2.unshift(r); d.room_pin = p2; return d; }, '채팅 목록');
        renderRooms(); toast(pinOn ? '고정 풀었습니다' : '위에 고정했습니다');
      } catch (err) { fail(err); }
    } }, { label: '채팅방 수정', icon: 'edit', run: function () { editRoom(r); } }];
    if (x.custom) items.push({ label: '방 나가기', icon: 'out', del: true, run: async function () {
      if (!(await ask(x.name + ' 방에서 나가시겠습니까?', '목록에서만 빠지고 대화 기록은 저장소에 남습니다.', '나가기', true))) return;
      saveRooms(function (rs) { return rs.filter(function (g) { return g.id !== r; }); });
    } });
    if (!x.custom) items.push({ label: '채팅방 나가기', icon: 'out', del: true, run: async function () {
      if (!(await ask(x.name + ' 방에서 나가시겠습니까?', '목록에서 빠지고, 새 메시지가 오면 다시 생깁니다. 대화 기록은 남습니다.', '나가기', true))) return;
      try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.room_left = d.room_left || {}; d.room_left[r] = stamp(); if (d.room_pin) d.room_pin = d.room_pin.filter(function (y) { return y !== r; }); return d; }, '방 나가기'); } catch (e) { fail(e); return; }
      if (room === r && wide()) go('vRooms'); renderRooms();
    } });
    if (el) popMenu(el, items); else menu(items);
  }
  function editRoom(r) {
    var x = roomInfo(r), g = groups().find(function (y) { return y.id === r; });
    var box = full('채팅방 수정');
    var hd = $('.full .top', layer), sv = document.createElement('button'); sv.type = 'button'; sv.className = 'btn pri small'; sv.textContent = '저장'; hd.appendChild(sv);
    var era = (g && g.era === 'now') ? 'now' : '2004', mem = g ? (g.members || []).slice() : [];
    var h = '<div class="fedit"><div class="fld"><label for="erName">방 이름</label><input id="erName" maxlength="24"></div>';
    if (g) {
      h += '<div class="fld"><label>시대</label></div><div class="seg3 two2" id="erEra"><button type="button" data-e="2004">2004년</button><button type="button" data-e="now">현대</button></div>'
        + '<div class="fld"><label>방식</label></div><div class="seg3 two2" id="erFace"><button type="button" data-f="">문자</button><button type="button" data-f="1">현실</button></div>'
        + '<div class="fld"><label>누구랑</label></div><div class="picks">' + friendIds().map(function (pid) {
          return '<label class="pk"><input type="checkbox" value="' + esc(pid) + '"' + (mem.indexOf(pid) >= 0 ? ' checked' : '') + '><span class="av" data-pid="' + esc(pid) + '"></span><b></b></label>';
        }).join('') + '</div>';
    }
    h += mePickHTML('erMe', roomMe(r));
    box.innerHTML = h + '</div>';
    box.querySelectorAll('.mepick .av').forEach(function (el) { avatarHTML(el, el.dataset.pid); });
    $('#erName').value = g ? (g.name || '') : ((cfg.room_names || {})[r] || '');
    $('#erName').placeholder = g ? mem.map(pname).join('·') : pname(r);
    box.querySelectorAll('.picks:not(.mepick) .pk').forEach(function (l) { var pid = l.querySelector('input').value; l.querySelector('b').textContent = pname(pid); avatarHTML(l.querySelector('.av'), pid); });
    var paint = function () { box.querySelectorAll('#erEra button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.e === era); }); };
    var face = !!(g && g.face), pf = function () { box.querySelectorAll('#erFace button').forEach(function (b) { b.setAttribute('aria-pressed', !!b.dataset.f === face); }); };
    if (g) { paint(); $('#erEra').onclick = function (e) { var b = e.target.closest('[data-e]'); if (b) { era = b.dataset.e; paint(); } }; pf(); $('#erFace').onclick = function (e) { var b = e.target.closest('[data-f]'); if (b) { face = !!b.dataset.f; pf(); } }; }
    sv.onclick = async function () {
      var nm = $('#erName').value.trim();
      sv.disabled = true;
      if (g) {
        var pick = Array.from(box.querySelectorAll('.picks:not(.mepick) .pk input:checked')).map(function (i) { return i.value; });
        if (!pick.length) { toast('누구랑 할지 골라 주세요'); sv.disabled = false; return; }
        await saveRooms(function (rs) { rs.forEach(function (y) { if (y.id === r) { y.name = nm || pick.map(pname).join('·'); y.members = pick; y.era = era === 'now' ? 'now' : ''; if (face) y.face = true; else delete y.face; } }); });
      } else {
        try {
          cfg = await Core.modifyJSON(CFG, {}, function (d) { d.room_names = d.room_names || {}; if (nm) d.room_names[r] = nm; else delete d.room_names[r]; return d; }, '방 이름');
          renderRooms(); renderHead();
        } catch (e) { fail(e); }
      }
      if ($('#erMe')) {
        var pv = mePickVal('erMe') || '';
        try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.room_persona = d.room_persona || {}; if (pv) d.room_persona[r] = pv; else delete d.room_persona[r]; return d; }, '방 프로필'); renderRooms(); } catch (e) { fail(e); }
      }
      sv.disabled = false; toast('저장했습니다');
    };
  }
  async function setFaceStyle(r, novel) {
    await saveRooms(function (rs) { rs.forEach(function (y) { if (y.id === r) { if (novel) y.novel = true; else delete y.novel; } }); });
    if (room === r) { renderHead(); renderChat(); }
    toast(novel ? '소설 모양으로 바꿨습니다' : '말풍선 모양으로 바꿨습니다');
  }
  async function saveRooms(fn) {
    try {
      cfg = await Core.modifyJSON(CFG, {}, function (d) {
        var rs = (d.rooms && d.rooms.length) ? d.rooms : JSON.parse(JSON.stringify(ROOMS_DEF));
        d.rooms = fn(rs) || rs; return d;
      }, '방');
      renderRooms(); renderHead(); if (!dirty) renderSettings();
    } catch (e) { fail(e); }
  }
  $('#roomAdd').onclick = function () { newChat(); };
  // '이 방에서 나' 고르기: 프사 붙은 칸으로
  function mePickHTML(id, cur) {
    var mps = Object.keys(cfg.personas || {}).filter(function (k) { return !(cfg.personas[k] || {}).removed; });
    if (!mps.length) return '';
    return '<div class="fld"><label>이 방에서 나</label></div><div class="picks mepick" id="' + id + '">'
      + ['me'].concat(mps.map(function (k) { return 'me:' + k; })).map(function (pid) {
        var v = pid === 'me' ? '' : pid.slice(3);
        return '<label class="pk"><input type="radio" name="' + id + '" value="' + esc(v) + '"' + ((cur || 'me') === pid ? ' checked' : '') + '><span class="av" data-pid="' + esc(pid) + '"></span><b>' + esc(pname(pid)) + '</b></label>';
      }).join('') + '</div>';
  }
  function mePickVal(id) { var c = document.querySelector('#' + id + ' input:checked'); return c ? c.value : null; }
  function newChat(preset) {
    var box = full('새 채팅');
    var hd = $('.full .top', layer), sv = document.createElement('button'); sv.type = 'button'; sv.className = 'btn pri small'; sv.textContent = '만들기'; hd.appendChild(sv);
    var era = (preset && preset.era) || '2004';
    box.innerHTML = '<div class="fedit"><div class="fld" id="ncNameF"><label for="ncName">방 이름</label><input id="ncName" maxlength="24"></div>'
      + '<div class="fld"><label>시대</label></div><div class="seg3 two2" id="ncEra"><button type="button" data-e="2004">2004년</button><button type="button" data-e="now">현대</button></div>'
      + '<div class="fld"><label>방식</label></div><div class="seg3 two2" id="ncFace"><button type="button" data-f="">문자</button><button type="button" data-f="1">현실</button></div>'
      + '<div class="fld"><label>누구랑</label></div><div class="picks">' + friendIds().map(function (pid) {
        return '<label class="pk"><input type="checkbox" value="' + esc(pid) + '"><span class="av" data-pid="' + esc(pid) + '"></span><b></b></label>';
      }).join('') + '</div>'
      + mePickHTML('ncMe', preset && preset.me)
      + '</div>';
    box.querySelectorAll('.mepick .av').forEach(function (el) { avatarHTML(el, el.dataset.pid); });
    box.querySelectorAll('.picks:not(.mepick) .pk').forEach(function (l) { var pid = l.querySelector('input').value; l.querySelector('b').textContent = pname(pid); avatarHTML(l.querySelector('.av'), pid); });
    var paint = function () { box.querySelectorAll('#ncEra button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.e === era); }); };
    paint(); $('#ncEra').onclick = function (e) { var b = e.target.closest('[data-e]'); if (b) { era = b.dataset.e; paint(); } };
    var face = !!(preset && preset.face), pf = function () { box.querySelectorAll('#ncFace button').forEach(function (b) { b.setAttribute('aria-pressed', !!b.dataset.f === face); }); $('#ncNameF').hidden = face; };
    pf(); $('#ncFace').onclick = function (e) { var b = e.target.closest('[data-f]'); if (b) { face = !!b.dataset.f; pf(); } };
    var nameIn = $('#ncName');
    sv.onclick = async function () {
      var mem = Array.from(box.querySelectorAll('.picks:not(.mepick) .pk input:checked')).map(function (i) { return i.value; });
      if (!mem.length) { toast('누구랑 할지 골라 주세요'); return; }
      var id = 'r' + Date.now().toString(36), nm = (!face && nameIn.value.trim()) || mem.map(pname).join('·');
      sv.disabled = true;
      var pv = mePickVal('ncMe') || '';
      await saveRooms(function (rs) { rs.push({ id: id, name: nm, members: mem, era: era === 'now' ? 'now' : '', persona: pv || undefined, face: face || undefined }); });
      closeLayer(); openRoom(id);
    };
  }
  // 방마다 쓰다 만 글 따로 보관
  var drafts = {}; try { drafts = JSON.parse(localStorage.getItem('cherry_draft') || '{}') || {}; } catch (e) {}
  function keepDraft() {
    if (!room || typeof tIn === 'undefined' || !tIn) return; var v = tIn.value;
    if (v.trim()) drafts[room] = v; else delete drafts[room];
    try { localStorage.setItem('cherry_draft', JSON.stringify(drafts)); } catch (e) {}
  }
  var SEND_IC = { send: '<path d="M12 18.5V6M6.5 11.5 12 6l5.5 5.5"/>', reply: '<circle cx="6.5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="17.5" cy="12" r="1.7" fill="currentColor" stroke="none"/>', cont: '<path d="M7 6.5l5.5 5.5L7 17.5M13 6.5l5.5 5.5-5.5 5.5"/>' };
  function updSend() {      // 현실방은 비어 있어도 전송: 내가 보낸 게 남아 있으면 '답 받기', 아니면 '이어서 진행' (아이콘으로 구분)
    var fc = roomInfo(room).face && curTab === 'vChat', empty = !tIn.value.trim() && !stkPick;
    bSend.disabled = empty && !fc;
    var mode = 'send';
    if (fc && empty) { var lm = (store.chat || []).filter(function (m) { return !m.hid; }).slice(-1)[0]; mode = lm && lm.from === 'me' && !lm.sceneEnd && !lm.sceneStart && !lm.cont ? 'reply' : 'cont'; }
    if (bSend.dataset.mode !== mode) { bSend.dataset.mode = mode; var sv = bSend.querySelector('svg'); if (sv) sv.innerHTML = SEND_IC[mode]; bSend.setAttribute('aria-label', mode === 'reply' ? '답 받기' : mode === 'cont' ? '이어서 진행' : '보내기'); }
  }
  function loadDraft(r) { tIn.value = drafts[r] || ''; grow(tIn, 130); updSend(); }
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'tIn') { clearTimeout(keepDraft.t); keepDraft.t = setTimeout(keepDraft, 400); } });
  // Esc: 열린 것부터 하나씩 닫고, 마지막엔 채팅 창 닫기
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
    if (document.querySelector('.viewer,.callov,.cpick')) return;          // 사진 보기·통화는 각자 처리
    e.preventDefault();
    if (!layer.hidden) { var cx = layer.querySelector('.acts button:not(.pri)'); if (cx) cx.click(); else closeLayer(); return; }      // 확인창은 '취소'로
    var fl = document.querySelectorAll('.popcard,.ilpop,.pov,.igsn,.igsl,.igpe,.capsheet'); fl = fl[fl.length - 1];      // 떠 있는 창: 맨 위 것부터
    if (fl) {
      if (fl.classList.contains('popcard')) { closePop(); return; }
      var xb = fl.querySelector('[aria-label="닫기"],[aria-label="뒤로"],.x,.igx'); if (xb) xb.click(); else fl.remove(); return;
    }
    if ($('#stkPanel') || stkPick) { stkPanel(false); if (stkPick) stkPrev(null); return; }
    if (capSel) { endCap(); return; }
    if ($('.sbar')) { closeSearch(); return; }
    if (replyTo) { setReply(null); return; }
    if (curTab !== 'vChat') { if (window.cherryDesktop && !SOLO) window.close(); return; }     // PC 프로그램 메인 창: 트레이로 숨기기
    keepDraft();
    if (SOLO) window.close(); else if (!wide()) go('vRooms');
  });
  function leaveUI() {           // 방을 나갈 때 열려 있던 메뉴, 창 다 닫기
    try {
      if ($('#stkPanel')) stkPanel(false); if (stkPick) stkPrev(null);
      if (capSel) endCap(); closeSearch();
      if (!layer.hidden) closeLayer();
    } catch (e) {}
  }
  async function openRoom(r) {
    if (lockedRoom(r)) { lockSay(r); return; }
    if (pcNarrow()) { if (!layer.hidden) closeLayer(); markRead(r); popRoom(r); renderRooms(); return; }   // PC 좁은 창: 채팅은 늘 따로 창
    keepDraft(); leaveUI(); setTimeout(function () { try { pairPin(r); } catch (e) {} }, 2500);
    if (typeof setReply === 'function') setReply(null);
    if (typeof closeSearch === 'function') closeSearch();
    var ie = log.querySelector('.ined'); if (ie) ie.remove(); rcWait = false;        // 고치던 칸이 남아 있으면 새 방을 못 그림
    room = r; store = stores[r] || (stores[r] = EMPTY()); shown = 200; loadDraft(r);
    go('vChat'); renderHead(); renderChat(true);
    if (r !== 'main' || !ready) {
      try { if (!busyR[r]) setStore(r, (await Core.readJSON(RP(r), EMPTY())).data); } catch (e) { fail(e); }
      if (room === r) renderChat(true);
    }
  }
  $('#bBack').onclick = function () { keepDraft(); leaveUI(); if (SOLO) { window.close(); return; } closeSearch(); if (capSel) endCap(); go('vRooms'); };
  $('#bFold') && ($('#bFold').onclick = function () { var on = document.documentElement.classList.toggle('fold'); try { localStorage.setItem('cherry_fold', on ? '1' : '0'); } catch (e) {} });
  // PC: 목록 칸 너비 끌어서 조절
  (function () {
    var app = document.querySelector('.app'), h = document.createElement('div'); h.className = 'lgrip'; app.appendChild(h);
    var set = function (w) { w = Math.max(260, Math.min(640, Math.round(w))); app.style.setProperty('--lw', w + 'px'); return w; };
    try { var sv = +localStorage.getItem('cherry_lw'); if (sv) set(sv); } catch (e) {}
    h.addEventListener('pointerdown', function (e) {
      if (!wide()) return; e.preventDefault(); h.setPointerCapture(e.pointerId); document.documentElement.classList.add('resizing');
      var rc = app.getBoundingClientRect(), z = rc.width / app.offsetWidth || 1, w = 0;
      var mv = function (ev) { w = set((ev.clientX - rc.left) / z - 76); };
      var up = function () { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); document.documentElement.classList.remove('resizing'); if (w) try { localStorage.setItem('cherry_lw', w); } catch (e) {} };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
    h.addEventListener('dblclick', function () { app.style.removeProperty('--lw'); try { localStorage.removeItem('cherry_lw'); } catch (e) {} });
  })();
  document.addEventListener('dblclick', function (e) { var b = (wide() || pcNarrow()) && e.target.closest('[data-room]'); if (b && b.closest('#roomList,#faceList,.flist,#vFriends,#vRooms,#vFace')) { e.preventDefault(); if (pcNarrow()) markRead(b.dataset.room); popRoom(b.dataset.room); if (pcNarrow()) renderRooms(); } else if (b && wide()) { e.preventDefault(); popRoom(b.dataset.room); } });
  $('#bPop') && ($('#bPop').onclick = function () { keepDraft(); popRoom(room); });
  function mdlLabel() {        // 현실방 입력칸 아래 모델 버튼 글씨
    var b = $('#bModel'); if (!b) return;
    var cur = (cfg.room_model || {})[room], def = ((cfg.models || {}).light || [])[0] || 'claude-sonnet-5-5', id = cur || def;
    b.firstChild.textContent = ((AI_MODELS.filter(function (o) { return o[0] === id; })[0] || [0, id])[1]) + (cur ? '' : ' · 기본');
  }
  if ($('#bModel')) $('#bModel').addEventListener('mousedown', function (e) { e.preventDefault(); });
  if ($('#bModel')) $('#bModel').addEventListener('click', function () {
    var r = room, cur = (cfg.room_model || {})[r];
    menu([{ label: '기본 (설정 따라)' + (cur ? '' : '  ✓'), run: function () { setRoomModel(r, ''); } }].concat(AI_MODELS.map(function (o) { return { label: o[1] + (o[0] === cur ? '  ✓' : ''), run: function () { setRoomModel(r, o[0]); } }; })));
  });
  async function setRoomModel(r, id) {
    try {
      cfg = await Core.modifyJSON(CFG, {}, function (d) { d.room_model = d.room_model || {}; if (id) d.room_model[r] = id; else delete d.room_model[r]; return d; }, '방 모델');
      closeLayer(); mdlLabel(); toast(id ? '이 방은 ' + ((AI_MODELS.filter(function (o) { return o[0] === id; })[0] || [0, id])[1]) + '로 답합니다' : '이 방은 기본 모델로');
    } catch (e) { fail(e); }
  }
  var RI = {
    board: '<path d="M5 4.5h14v15H5zM8.5 9h7M8.5 12.5h7M8.5 16h4"/>',
    fstyle: '<rect x="4" y="5" width="11" height="7" rx="3.5"/><rect x="9" y="13" width="11" height="6" rx="3"/>',
    end: '<path d="M5 5h14v14H5z" rx="2"/><path d="M9 9h6v6H9z"/>',
    call: '<path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/>',
    bm: '<path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.5a1 1 0 0 1 1-1z"/>',
    model: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2.5v2.5M15 2.5v2.5M9 19v2.5M15 19v2.5M2.5 9h2.5M2.5 15h2.5M19 9h2.5M19 15h2.5"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
    font: '<path d="M5 19l5.5-14h3L19 19M7.5 13.5h9"/>',
    regen: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4"/>',
    mem: '<path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.5A3 3 0 0 0 7 18a2.5 2.5 0 0 0 5 .5V6a2 2 0 0 0-3-1.5zM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.5A3 3 0 0 1 17 18a2.5 2.5 0 0 1-5 .5"/>',
    text: '<path d="M4 7V5h10v2M9 5v14M7 19h4M14 12v-1.5h6V12M17 10.5V19M15.5 19h3"/>',
    style: '<path d="M4.5 19.5l1-4L15 6a2 2 0 0 1 3 3l-9.5 9.5z"/>',
    photo: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M6.5 16l3.5-4 3 3 2-2 2.5 3"/><circle cx="15" cy="9" r="1.3"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
    letter: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
    heart: '<path d="M12 19.5s-7-4.3-7-9.3A4 4 0 0 1 12 8a4 4 0 0 1 7 2.2c0 5-7 9.3-7 9.3z"/>',
    reload: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4.5V8h-3.5"/>',
    name: '<path d="M4.5 19.5l1-4L15 6a2 2 0 0 1 3 3l-9.5 9.5z"/>',
    bg: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M3.5 15.5l4.5-4.5 4 4 2.5-2.5 6 3.5"/><circle cx="15.5" cy="9" r="1.5"/>',
    cap: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>'
  };
  function riRow(k, label, cls) { return '<button type="button" class="rirow' + (cls ? ' ' + cls : '') + '" data-ri="' + k + '">' + (RI[k] ? '<svg viewBox="0 0 24 24">' + RI[k] + '</svg>' : '') + '<span>' + esc(label) + '</span></button>'; }
  // 채팅방 배경 사진 (방마다, 또는 모든 방)
  function bgOf(r) { var b = cfg.room_bg || {}; return b[r] || b['*'] || ''; }
  async function applyRoomBg() {
    var V = $('#vChat'), p = bgOf(room), want = room;
    if (!p) { V.style.backgroundImage = ''; V.classList.remove('hasbg'); return; }
    try { var u = await Core.imageURL(p); if (room !== want) return; if (u) { var vl = roomInfo(want).face ? (nvGet('veil') || 'light') : 'none', vc = vl === 'dark' ? 'rgba(12,10,10,.55)' : vl === 'light' ? 'color-mix(in srgb,var(--bg) 72%,transparent)' : ''; document.documentElement.classList.toggle('veil-dark', vl === 'dark'); V.style.backgroundImage = (vc ? 'linear-gradient(' + vc + ',' + vc + '),' : '') + 'url("' + u + '")'; V.classList.add('hasbg'); } } catch (e) {}
  }
  function bgMenu(r) {
    var pick = function (key) {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true; document.body.appendChild(inp);
      inp.onchange = async function () {
        var f = inp.files[0]; inp.remove(); if (!f) return; toast('사진 올리는 중입니다');
        try {
          var up = await Core.uploadImage(f, 'bg');
          cfg = await Core.modifyJSON(CFG, {}, function (d) { d.room_bg = d.room_bg || {}; d.room_bg[key] = up.path; if (key === '*') Object.keys(d.room_bg).forEach(function (k) { if (k !== '*') delete d.room_bg[k]; }); return d; }, '배경');
          applyRoomBg(); toast('배경 바꿨습니다');
        } catch (e) { fail(e); }
      };
      inp.click();
    };
    var items = [{ label: '이 방 배경 고르기', run: function () { pick(r); } }, { label: '모든 방 배경 고르기', run: function () { pick('*'); } }];
    if (bgOf(r)) items.push({ label: '기본 배경으로', del: true, run: async function () {
      try { cfg = await Core.modifyJSON(CFG, {}, function (d) { d.room_bg = d.room_bg || {}; if (d.room_bg[r]) delete d.room_bg[r]; else delete d.room_bg['*']; return d; }, '배경'); applyRoomBg(); toast('기본으로 돌렸습니다'); } catch (e) { fail(e); }
    } });
    closeLayer(); setTimeout(function () { menu(items); }, 60);
  }
  function roomPanel() {
    var r = room, x = roomInfo(r), mem = x.group ? x.members : [x.pid];
    var box = full(''); box.parentNode.classList.add('rinfo'); layer.classList.add('rside'); layer.onclick = function (e) { if (e.target === layer) slideClose(); };
    var photos = store.chat.filter(function (m) { return m.img; }).slice(-15).reverse();
    var h = '<div class="rihead"><div class="' + (x.group ? 'gav big' : 'av huge') + '" id="riAv"></div><b></b></div>';
    var curM = (cfg.room_model || {})[r], mName = curM ? ((AI_MODELS.filter(function (o) { return o[0] === curM; })[0] || [0, curM])[1]) : '기본';
    var af0 = !x.group ? affOf(r) : '';
    var afn = af0 ? affOf.n : null;
    if (af0) h += '<div class="ricard riaff' + (afn != null ? ' shut' : '') + '"><b>호감' + (afn != null ? '<em>' + AFF_ST[afn] + '</em>' : '') + '</b><span>' + esc(af0) + '</span>' + (afn != null ? '<i class="affbar">' + AFF_ST.map(function (_, k) { return '<u' + (k <= afn ? ' class="on"' : '') + '></u>'; }).join('') + '</i>' : '') + '</div>';
    if (x.face) {          // 현실방: 소설에 맞는 메뉴
      h += '<div class="ricard">' + riRow('search', '대화 검색') + riRow('bm', '북마크') + (arkWho(r).world ? riRow('board', '사내게시판') : '') + riRow('cap', '대화 캡처') + '</div>';      // 보기
      h += '<div class="ricard">' + riRow('mem', '기억') + (x.group ? '' : riRow('style', '문체 지침')) + riRow('model', '모델 · ' + mName) + '</div>';      // AI
      h += '<div class="ricard">' + riRow('fstyle', '글 모양 · ' + (x.novel ? '소설' : '말풍선')) + (x.group ? '' : riRow('pair', '문자방 잇기' + ((pairOf(r) || {}).id ? ' · ' + pairName((pairOf(r) || {}).id) : ''))) + riRow('imp', '사칭 · ' + (x.imp === 'all' ? '대사까지' : x.imp === 'act' ? '행동만' : '안 함')) + (x.novel ? riRow('text', '화면') : '') + riRow('reload', '새로고침') + '</div>';      // 화면 (장면 시작 · 끝은 + 메뉴에)
    } else {
      h += '<div class="ricard">' + riRow('photo', '사진') + (photos.length ? '<div class="ristrip"></div>' : '') + '</div>';
      h += '<div class="ricard">' + riRow('search', '대화 검색') + riRow('bm', '북마크') + (arkWho(r).world ? riRow('board', '사내게시판') : '') + riRow('heart', '반응 모아 보기') + riRow('cap', '대화 캡처') + (r === 'main' ? riRow('letter', '편지') : '') + '</div>';      // 보기
      h += '<div class="ricard">' + riRow('call', '통화') + riRow('regen', '다시 답하기') + riRow('mem', '기억') + riRow('model', '모델 · ' + mName) + '</div>';      // AI
      h += '<div class="ricard">' + riRow('bg', '배경 사진') + riRow('reload', '새로고침') + '</div>';      // 화면
    }
    h += '<div class="ricard"><h4>대화상대</h4><div class="rimem"></div></div>';
    h += '<div class="ricard">' + riRow('name', '채팅방 수정') + riRow('clear', '대화 내용 모두 지우기', 'del') + (x.custom ? riRow('leave', '채팅방 나가기', 'del') : '') + '</div>';
    box.innerHTML = h;
    var afc = $('.riaff.shut', box); if (afc) afc.onclick = function () { afc.classList.toggle('shut'); };        // 지금 사이(칸)는 눌렀을 때만 보임
    $('.rihead b', box).textContent = x.name + (x.group ? ' ' + (mem.length + 1) : '');
    var A = $('#riAv', box);
    if (x.group) mem.slice(0, 2).forEach(function (pid) { var d = document.createElement('div'); d.className = 'av'; A.appendChild(d); avatarHTML(d, pid); });
    else avatarHTML(A, x.pid);
    A.onclick = function () { if (!x.group) bigPic(A); };
    var st = $('.ristrip', box);
    photos.forEach(function (m) {
      var t = document.createElement('button'); t.type = 'button'; t.className = 'rith';
      Core.imageURL(m.img).then(function (u) { if (u) { t.style.backgroundImage = 'url("' + u + '")'; t.dataset.u = u; } }).catch(function () {});
      t.onclick = function () { if (!t.dataset.u) return; var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = t.dataset.u; v.onclick = function () { v.remove(); }; document.body.appendChild(v); };
      st.appendChild(t);
    });
    var ml = $('.rimem', box);
    [roomMe(r)].concat(mem).forEach(function (pid) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'rimrow';
      b.innerHTML = '<div class="av"></div>' + (isMe(pid) ? '<i class="me">나</i>' : '') + '<span></span>';
      b.lastChild.textContent = pname(pid); avatarHTML(b.firstChild, pid);
      b.onclick = function () { closeLayer(); setTimeout(function () { openFriend(pid); }, 0); };
      ml.appendChild(b);
    });
    box.onclick = async function (e) {
      var a = e.target.closest('[data-ri]'); if (!a) return; var k = a.dataset.ri;
      if (k === 'photo') { var s2 = $('.ristrip', box); if (s2) s2.scrollTo({ left: 0, behavior: 'smooth' }); }
      else if (k === 'search') { closeLayer(); $('#bSearch').onclick(); }
      else if (k === 'heart') { closeLayer(); $('#bFav').onclick(); }
      else if (k === 'call') { closeLayer(); callBack = curTab; setTimeout(function () { go('vCall'); }, 0); }
      else if (k === 'bm') { closeLayer(); setTimeout(bookmarks, 0); }
      else if (k === 'board') { closeLayer(); setTimeout(function () { board(r); }, 0); }
      else if (k === 'reload') { closeLayer(); if (!busyR[r]) reloadChat(); }
      else if (k === 'name') editRoom(r);
      else if (k === 'bg') bgMenu(r);
      else if (k === 'model') {
        menu([{ label: '기본 (설정 따라)', run: function () { setRoomModel(r, ''); } }].concat(AI_MODELS.map(function (o) { return { label: o[1] + (o[0] === curM ? '  ✓' : ''), run: function () { setRoomModel(r, o[0]); } }; })));
      }
      else if (k === 'font') { menu(FONTS.map(function (f) { return { label: f[1] + (f[0] === curFont('novel') ? '  ✓' : ''), run: function () { setFont('novel', f[0]); closeLayer(); } }; })); }
      else if (k === 'text') nvText(r);
      else if (k === 'fstyle') { closeLayer(); setFaceStyle(r, !x.novel); }
      else if (k === 'pair') {        // 이 현실방이 어느 문자방과 같은 이야기인지 직접 고름 (프로필이 달라도 이어짐)
        var cur0 = (pairOf(r) || {}).id || '', ids = [x.pid, x.pid + '-now'].concat(groups().filter(function (g) { return !g.face && !g.self && (g.members || []).length === 1 && g.members[0] === x.pid; }).map(function (g) { return g.id; })).filter(function (id, k2, a) { return a.indexOf(id) === k2 && (id !== x.pid + '-now' || groups().some(function (g) { return g.id === id; }) || stores[id]); });
        menu(ids.map(function (id) { return { label: pairName(id) + (id === cur0 ? '  ✓' : ''), run: function () { closeLayer(); saveRooms(function (rs) { rs.forEach(function (y) { if (y.id === r) y.pair = id; }); }).then(function () { toast('문자방을 이었습니다'); }); } }; }));
      }
      else if (k === 'imp') { menu([['', '안 함'], ['act', '행동만'], ['all', '대사까지']].map(function (o) { return { label: o[1] + ((x.imp || '') === o[0] ? '  ✓' : ''), run: function () { closeLayer(); saveRooms(function (rs) { rs.forEach(function (y) { if (y.id === r) { if (o[0]) y.imp = o[0]; else delete y.imp; } }); }).then(function () { toast('사칭 · ' + o[1] + '(으)로 바꿨습니다'); }); } }; })); }
      else if (k === 'end') { closeLayer(); endScene(); }
      else if (k === 'regen') { closeLayer(); if (!lastReply()) toast('다시 할 답장이 없습니다'); else setTimeout(regenMenu, 200); }
      else if (k === 'mem') memSheet(r);
      else if (k === 'style') { closeLayer(); editFriend(x.pid); }
      else if (k === 'letter') { closeLayer(); if (pcNarrow() || wide()) go('vLetter'); else { letterFrom = 'vChat'; go('vLetter'); } }
      else if (k === 'cap') { closeLayer(); var last = store.chat[store.chat.length - 1]; startCap(last && last.id); }
      else if (k === 'clear') { closeLayer(); clearChat(r); }
      else if (k === 'leave') {
        if (!(await ask(x.name + ' 방에서 나가시겠습니까?', '목록에서만 빠지고 대화 기록은 저장소에 남습니다.', '나가기', true))) return;
        await saveRooms(function (rs) { return rs.filter(function (g) { return g.id !== r; }); });
        go('vRooms');
      }
    };
  }
  $('#bMenu').onclick = roomPanel;
  (function () {        // 채팅방: 오른쪽 끝에서 왼쪽으로 쓸면 메뉴
    var x0 = 0, y0 = 0, on = false;
    var mv = function (e) {
      if (!on) return; var t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx)) { on = false; document.removeEventListener('touchmove', mv); return; }
      if (dx < -56 && Math.abs(dx) > Math.abs(dy) * 1.3) { on = false; document.removeEventListener('touchmove', mv); haptic(); roomPanel(); }
    };
    document.addEventListener('touchstart', function (e) {
      on = false;
      if (PC || wide() || e.touches.length !== 1 || curTab !== 'vChat' || !layer.hidden || capSel || document.querySelector('.callov:not(.mini),.viewer,.mbox')) return;
      var t = e.touches[0]; if (t.clientX < innerWidth - 30 || !e.target.closest('#vChat')) return;
      x0 = t.clientX; y0 = t.clientY; on = true; document.addEventListener('touchmove', mv, { passive: true });
    }, { passive: true });
    var end = function () { if (on) { on = false; document.removeEventListener('touchmove', mv); } };
    document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
  })();
  $('#topAv').onclick = function () { var x = roomInfo(room); if (!x.group) openFriend(x.pid); };
  // 문자방 ↔ 현실방 짝 (같은 사람, 같은 시대, 같은 프로필)
  function pairName(id) {        // 짝 고를 때 보이는 이름: 방 이름 · 시대 · 마지막 말 날짜 (이름이 같은 방이 많아서)
    var x = roomInfo(id), lm = lastOf(id), d = lm && lm.at ? new Date(lm.at) : null;
    var nm = /-now$/.test(id) && !groups().some(function (g) { return g.id === id; }) ? pname(id.slice(0, -4)) : x.name;
    return nm + ' · ' + (x.era === 'now' || /-now$/.test(id) ? '현대' : '2004') + (d ? ' · ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일' : '');
  }
  function pairOf(r) {
    var x = roomInfo(r); if (x.group) return null;
    var pid = x.pid, era = x.era === 'now' ? 'now' : '', me = roomMe(r), gs = groups(), g0 = gs.find(function (g) { return g.id === r; }) || {};
    var has = function (id) { return id === pid || id === pid + '-now' || gs.some(function (g) { return g.id === id; }); };
    var seen = function (id) { try { return id === 'main' || listed(roomInfo(id)); } catch (e) { return true; } };        // 목록에 보이는 방인지 (비어서 숨은 방은 뒤로)
    if (x.face) {        // 현실방 → 문자방: 이어 둔 방 먼저, 없으면 목록에 보이는 문자방 중 같은 프로필
      var def = era === 'now' ? pid + '-now' : pid;
      if (g0.pair && has(g0.pair)) return { id: g0.pair, face: false, pid: pid, era: era };
      var ts = gs.filter(function (g) { return !g.face && !g.self && (g.members || []).length === 1 && g.members[0] === pid && (g.era === 'now' ? 'now' : '') === era; }).map(function (g) { return g.id; });
      if (ts.indexOf(def) < 0 && era !== 'now') ts.unshift(def);
      var pool = ts.filter(seen); if (!pool.length) pool = ts;
      var same = pool.filter(function (id) { return roomMe(id) === me; });
      return { id: same[0] || pool[0] || def, face: false, pid: pid, era: era };
    }
    var fs = gs.filter(function (g) { return g.face && (g.members || []).length === 1 && g.members[0] === pid && (g.era === 'now' ? 'now' : '') === era && roomMe(g.id) === me; });
    var fAll = gs.filter(function (g) { return g.face && (g.members || []).length === 1 && g.members[0] === pid && (g.era === 'now' ? 'now' : '') === era; });
    var f = gs.filter(function (g) { return g.face && g.pair === r && (g.members || []).length === 1 && g.members[0] === pid; })[0] || fs.filter(function (g) { return !g.pair || !has(g.pair); })[0] || fs[0] || (fAll.length === 1 && (!fAll[0].pair || !has(fAll[0].pair)) ? fAll[0] : null);        // 현실방이 하나뿐이면 프로필이 달라도 그 방        // 이 방에 이어 둔 현실방 먼저 (분기는 뒤)
    if (f && !seen(f.id)) { var f2 = fAll.filter(function (g) { return seen(g.id) && (g.pair === r || !g.pair || !has(g.pair)); })[0]; if (f2) f = f2; }
    return { id: f ? f.id : '', face: true, pid: pid, era: era, me: me };
  }
  function pairPin(r) {        // 현실방에 들어가면 짝인 문자방을 한 번 적어 둠 (서버도 같은 방을 보게)
    var x = roomInfo(r); if (!x.face || x.group) return; var g0 = groups().find(function (g) { return g.id === r; }); if (!g0 || g0.pair) return;
    var p = pairOf(r); if (!p || !p.id) return; try { if (p.id !== 'main' && !listed(roomInfo(p.id))) return; } catch (e) { return; }
    saveRooms(function (rs) { rs.forEach(function (y) { if (y.id === r && !y.pair) y.pair = p.id; }); });
  }
  async function switchPair() {
    var p = pairOf(room); if (!p) return; haptic();
    var id = p.id;
    if (p.face && !id) {
      id = 'r' + Date.now().toString(36);
      try { await saveRooms(function (rs) { var from = room; rs.push({ id: id, name: pname(p.pid), members: [p.pid], era: p.era || undefined, face: true, persona: p.me === 'me' ? undefined : p.me.slice(3), pair: from }); }); } catch (e) { fail(e); return; }
    } else if (!p.face && p.era === 'now' && !groups().some(function (g) { return g.id === id; })) {
      try { await saveRooms(function (rs) { rs.push({ id: id, name: pname(p.pid), members: [p.pid], era: 'now' }); }); } catch (e) { fail(e); return; }
    }
    openRoom(id);
  }
  $('#topName').onclick = function (e) { if (!e.target.closest('.swp,.swpb')) return; if (pairOf(room)) switchPair(); };      // 화살표 눌렀을 때만 문자방 ↔ 현실방

  // 왼쪽 가장자리에서 오른쪽으로 밀면 목록으로
  (function () {
    var V = $('#vChat'), sx = 0, sy = 0, dx = 0, t0 = 0, on = false, locked = false;
    V.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1 || !layer.hidden || capSel) return;
      var t = e.touches[0]; if (t.clientX > 36) return;
      sx = t.clientX; sy = t.clientY; dx = 0; t0 = Date.now(); on = true; locked = false;
    }, { passive: true });
    V.addEventListener('touchmove', function (e) {
      if (!on) return;
      var t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
      if (!locked) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { on = false; return; }
        if (mx < 8) return;
        locked = true; $('#vRooms').hidden = false; $('#tabs').hidden = false; renderRooms();
        V.classList.add('dragging'); $('#vRooms').classList.add('under');
      }
      dx = Math.max(0, mx); e.preventDefault();
      V.style.transform = 'translateX(' + dx + 'px)';
      $('#vRooms').style.transform = 'translateX(' + (-25 + dx / V.offsetWidth * 25) + '%)';
    }, { passive: false });
    function end() {
      if (!on) return; on = false; if (!locked) return;
      var W = V.offsetWidth, v = dx / Math.max(1, Date.now() - t0), done = dx > W * 0.35 || v > 0.6;
      V.classList.add('snap'); $('#vRooms').classList.add('snap');
      V.style.transform = 'translateX(' + (done ? W : 0) + 'px)';
      $('#vRooms').style.transform = done ? 'translateX(0)' : 'translateX(-25%)';
      setTimeout(function () {
        V.classList.remove('dragging', 'snap'); $('#vRooms').classList.remove('under', 'snap');
        V.style.transform = ''; $('#vRooms').style.transform = '';
        if (done) { swiped = true; go('vRooms'); swiped = false; }
        else { $('#vRooms').hidden = true; $('#tabs').hidden = true; }
      }, 230);
      if (done) haptic();
    }
    V.addEventListener('touchend', end); V.addEventListener('touchcancel', end);
  })();

  // ------------------------------------------------------------ 프사
  // 테마 없을 때 기본 프사: 체리
  var CHERRY = '<svg class="cherry" viewBox="0 0 240 240" aria-hidden="true"><path d="M127 70c-7 12-15 28-21 50M127 70c2 14 6 26 12 40" fill="none" stroke-width="7.5" stroke-linecap="round"/><path d="M126 69c-6-16-20-24-40-25 8 15 22 25 40 25z"/><circle cx="127" cy="69" r="5"/><circle cx="96" cy="146" r="36"/><path fill-rule="evenodd" d="M118 132a28 28 0 1 0 56 0a28 28 0 1 0-56 0zM150 141c-9-6-14-10-14-15.5a6.2 6.2 0 0 1 14-3.8 6.2 6.2 0 0 1 14 3.8c0 5.5-5 9.5-14 15.5z"/></svg>';      // 테마 색 따라가는 체리
  function cherryAv(el) { el.textContent = ''; el.classList.add('cdef'); el.insertAdjacentHTML('beforeend', CHERRY); }
  async function avatarHTML(el, pid) {
    pid = pid || (el.dataset && el.dataset.pid) || 'main';
    var name = pname(pid), ph = pphoto(pid); el.textContent = name.slice(0, 1); el.classList.remove('kdef', 'cdef');
    var dps = ktheme && ktheme.main && ktheme.main.profiles;
    if (!ph && dps && dps.length) {
      var hsh = 0; for (var q = 0; q < pid.length; q++) hsh = (hsh * 31 + pid.charCodeAt(q)) | 0;
      el.textContent = ''; el.classList.add('kdef'); var di = new Image(); di.src = dps[Math.abs(hsh) % dps.length]; di.alt = ''; el.appendChild(di); return;
    }
    if (!ph) { cherryAv(el); return; }
    if (ph) {
      try { var u = await Core.imageURL(ph); if (u) { el.classList.remove('cdef'); el.textContent = ''; var i = new Image(); i.alt = ''; i.onerror = function () { i.remove(); if (!el.querySelector('img')) cherryAv(el); }; i.src = u; el.appendChild(i); } else cherryAv(el); } catch (e) { cherryAv(el); }      // 사진을 못 불러오면 빈 칸 말고 기본 그림
    }
  }
  function mpTime(v) {        // '2004년 3월 24일 밤 11시 10분' → { t: '(수) 23:10', d: '03-24' }
    v = String(v || ''); var y = /(\d{4})\s*년/.exec(v), mo = /(\d{1,2})\s*월/.exec(v), da = /(\d{1,2})\s*일/.exec(v), h = /(\d{1,2})\s*시/.exec(v), mi = /(\d{1,2})\s*분/.exec(v);
    var d = mo && da ? ('0' + mo[1]).slice(-2) + '-' + ('0' + da[1]).slice(-2) : '', wd = '';
    if (y && mo && da) { var dt = new Date(+y[1], +mo[1] - 1, +da[1]); if (!isNaN(dt)) wd = '(' + '일월화수목금토'[dt.getDay()] + ') '; }
    if (!h) return { t: wd + (v.replace(/^.*?일\s*/, '') || v), d: d };
    var hh = +h[1]; if (/(오후|저녁|밤)/.test(v) && hh < 12 && !(/밤/.test(v) && hh < 4)) hh += 12; if (/(오전|새벽|아침)/.test(v) && hh === 12) hh = 0;
    return { t: wd + ('0' + hh).slice(-2) + ':' + ('0' + (mi ? mi[1] : '0')).slice(-2), d: d };
  }
  function novelHTML(t) {
    var ps = String(t).trim().split(/\n+/), starred = ps.some(function (p) { return /^\*[\s\S]*\*$/.test(p.trim()); });
    return ps.map(function (p) {
      p = p.trim();
      var isNarr = /^\*[\s\S]*\*$/.test(p);
      if (starred && !isNarr && !/^["“'‘「]/.test(p)) p = '“' + p + '”';      // 대사는 큰따옴표로
      return '<p class="' + (isNarr ? 'nn' : starred ? 'nd' : '') + '">' + esc(p).replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/\*/g, '').replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }
  function actNames(t, mine) {        // 캐릭터 지문: 이름만 살짝 진하게 (누구 행동인지)
    var h = esc(t), x = roomInfo(room);
    var nm4 = function (p) { var pp = persona(p) || {}; return [pname(p), realName(p), pp.real, p === 'me' ? cfg.user_real : '', p === 'main' ? cfg.ai_real : '', (people()[p] || {}).real]; };
    var ns = [].concat.apply([], (mine ? [roomMe(room)] : (x.group ? x.members : [x.pid || 'main'])).map(nm4)).filter(function (n) { return n && String(n).length > 1 && n !== '나'; });
    ns = ns.filter(function (n, i) { return ns.indexOf(n) === i; });
    ns.sort(function (a, b) { return b.length - a.length; }).forEach(function (n) { var en = esc(n); h = h.split(en).join('\u0000' + en + '\u0001'); });
    return h.replace(/\u0000/g, '<b class="anm">').replace(/\u0001/g, '</b>');
  }
  function renderHead() { setTimeout(syncBar, 30); var fx0 = roomInfo(room).face; $('#bStk').hidden = !!fx0; if (fx0 && $('#stkPanel')) stkPanel(false);
    applyRoomBg();
    var x = roomInfo(room), A = $('#topAv');
    $('#vChat').classList.toggle('novel', !!x.novel); $('#vChat').classList.toggle('facechat', !!x.face && !x.novel); setTimeout(updSend, 0); mdlLabel();
    if (PC) {         // PC: 카톡처럼 왼쪽 위에 프사 + 이름, 아래 인원
      $('#topName').innerHTML = '<span class="tn"></span><small class="ts"><svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.5c1-3.6 3.8-5.4 7-5.4s6 1.8 7 5.4"/></svg>' + (x.group ? x.members.length + 1 : 2) + (x.era === 'now' && !arkWho(x.id).world ? ' · 현대' : '') + (x.face ? ' · 현실' : '') + '</small>';
      $('#topName .tn').textContent = x.name; A.hidden = false;
    } else $('#topName').textContent = x.name + (x.group ? ' ' + (x.members.length + 1) : '') + (x.era === 'now' && !arkWho(x.id).world ? ' · 현대' : '') + (x.face ? ' · 현실' : '');
    if (!x.group && !PC) { var tn0 = $('#topName').textContent; $('#topName').innerHTML = '<span class="tnw"></span>'; $('#topName .tnw').textContent = tn0; }
    if (!x.group && PC) $('#topName .tn').insertAdjacentHTML('beforeend', '<button type="button" class="swpb" title="' + (x.face ? '문자방으로' : '현실방으로') + '" aria-label="' + (x.face ? '문자방으로' : '현실방으로') + '"><svg viewBox="0 0 24 24"><path d="M17 3.5l3.5 3.5-3.5 3.5"/><path d="M4 11.5v-1A3.5 3.5 0 0 1 7.5 7h13"/><path d="M7 20.5L3.5 17 7 13.5"/><path d="M20 12.5v1a3.5 3.5 0 0 1-3.5 3.5h-13"/></svg></button>');      // PC: 문자방 ↔ 현실방 버튼
    if (!x.group && !PC) ($('#topName .tnw') || $('#topName')).insertAdjacentHTML('beforeend', '<svg class="swp" viewBox="0 0 24 24"><path d="M17 3.5l3.5 3.5-3.5 3.5"/><path d="M4 11.5v-1A3.5 3.5 0 0 1 7.5 7h13"/><path d="M7 20.5L3.5 17 7 13.5"/><path d="M20 12.5v1a3.5 3.5 0 0 1-3.5 3.5h-13"/></svg>');
    $('#topName').classList.toggle('canswp', !x.group);
    A.innerHTML = ''; A.className = x.group ? 'gav' : 'av';
    if (x.group) x.members.slice(0, 2).forEach(function (pid) { var d = document.createElement('div'); d.className = 'av'; A.appendChild(d); avatarHTML(d, pid); });
    else avatarHTML(A, x.pid);
  }

  // ------------------------------------------------------------ 채팅 그리기
  var log = $('#log'), stOpen = {};
  log.addEventListener('toggle', function (e) { var d = e.target; if (d.classList && d.classList.contains('mpd')) { var w = d.closest('.mp3w'); if (w) { if (d.open) stOpen[w.dataset.stid] = 1; else delete stOpen[w.dataset.stid]; } return; } if (d.dataset && d.dataset.stid) { if (d.open) stOpen[d.dataset.stid] = 1; else delete stOpen[d.dataset.stid]; } }, true);
  var AFF_ST = ['남', '아는 사이', '편한 사이', '신경 쓰이는 사이', '마음을 인정한 사이', '연인'];
  function affOf(r) {        // 캐릭터가 지금 나를 어떻게 보는지 한 줄 (이 방 · 짝인 방 중 최근)
    var best = null, look = function (st) { ((st && st.chat) || []).forEach(function (m) { if (m.aff && !m.hid && (!best || m.at > best.at)) best = m; }); };
    look(stores[r]); var pr = pairOf(r); if (pr && pr.id) look(stores[pr.id]);
    affOf.n = best && typeof best.affs === 'number' ? Math.max(0, Math.min(5, best.affs)) : best && typeof best.affn === 'number' ? Math.max(0, Math.min(5, Math.round(best.affn / 20))) : null;        // 가까운 정도: 여섯 칸 중 몇 번째 (있으면)
    return best ? best.aff : '';
  }
  function mtOf(r) {          // 수치(가이딩 등) 지금 값: 같은 프로필로 그 사람과 쓰는 방들 중 제일 최근 것. 수치를 안 쓰는 캐릭터면 null
    var x = roomInfo(r); if (!x || x.group || x.self) return null;
    var o = x.pid === 'main' ? cfg : people()[x.pid] || {}; if (!o.mt_name) return null;
    var me = roomMe(r), best = null;
    roomList().filter(function (y) { return !y.group && !y.self && y.pid === x.pid && roomMe(y.id) === me; }).map(function (y) { return y.id; }).concat([r]).forEach(function (id) {
      var ch = (stores[id] || {}).chat || [];
      for (var i = ch.length - 1; i >= 0; i--) if (typeof ch[i].mt === 'number' && !ch[i].hid) { if (!best || ch[i].at > best.at) best = ch[i]; break; }
    });
    var st = /처음\s*(?:값|수치)?\s*[은는이가:]?\s*(\d{1,3})/.exec(o.mt_rule || '');        // 아직 기록이 없으면 규칙에 적힌 처음 값
    return { name: o.mt_name, n: best ? best.mt : st ? Math.min(100, +st[1]) : null };
  }
  function loreN(t) { return (String(t || '').match(/^\[[^\]\n]+\]\s*$/gm) || []).length; }        // 로어북 항목 수: '[단어, 단어]' 한 줄 + 아래 내용
  // ------------------------------------------------------------ 세계관 상태창 (수치를 쓰는 캐릭터만)
  var ARK_T = ['손 잡기', '이마 맞대기', '안기', '입맞춤'];
  function arkLabel(k, r) { return k.k === 'out' ? '임무 투입' : k.k === 'back' ? (k.bad ? '임무 중 폭주' : '임무 종료') : k.k === 'guide' ? '가이딩 · ' + (k.t || '') : k.k === 'check' ? '정기 검진' : k.k === 'call' ? '긴급 호출' : k.k === 'ward' ? '비상 안정화실' : '폭주'; }
  function arkWho(r) { var x = roomInfo(r); return x.group ? {} : x.pid === 'main' ? cfg : people()[x.pid] || {}; }
  function arkSync(o) { return o.mt_sync == null ? '17' : String(o.mt_sync); }        // 동기화율 (따로 안 적으면 17)
  function arkStage(n) { return n == null ? '기록 없음' : n >= 95 ? '폭주 직전' : n >= 80 ? '감각 과부하' : n >= 50 ? '주의' : '안정'; }
  function arkNote(n, sy) {
    var a = n >= 95 ? '격리 검토. 전속 가이드 즉시 호출.' : n >= 80 ? '임무 투입 제한. 즉시 가이딩 요망.' : n >= 50 ? '수치 상승 중. 48시간 내 가이딩 권장.' : '이상 없음. 현 상태 유지.';
    return a + (sy !== '' && +sy < 30 ? ' 동기화율 기준 미달로 재배정 대상이나, 실측 가이딩 효율은 상위권. 원인 불명.' : '');
  }
  function codeOf(t) { var m = /코드\s*네임\s*\**\s*[:：]\s*\**\s*['"‘’“”]?([^\n,.(（/·|'"‘’“”*]{1,16})/.exec(String(t || '')); return m ? m[1].trim() : ''; }
  function arkName(pid) {        // 아이기스 화면에 뜨는 이름: '코드네임: …' 이 적혀 있으면 그걸로, 없으면 친구 이름
    var me = pid === 'me' || String(pid).indexOf('me:') === 0, o = pid === 'me' || pid === 'main' ? cfg : me ? persona(pid) || {} : people()[pid] || {};
    return (me ? codeOf(pid === 'me' ? (cfg.prompt || {}).user : o.info) : codeOf(o.mt_info) || codeOf((o.prompt || {}).character)) || pname(pid);
  }
  function arkCard(m) {
    var k = m.ark, r = room, x = roomInfo(r), o = arkWho(r), me = roomMe(r), call = k.k === 'call';
    var row = function (a, b) { return '<div><span>' + esc(a) + '</span><b>' + esc(b) + '</b></div>'; };
    return '<div class="arkc' + (call ? ' call' : '') + '" data-id="' + esc(m.id) + '" id="m-' + esc(m.id) + '"' + '' + '><div class="arkch"><b>' + (call ? '긴급 호출' : '정기 검진') + '</b><span>' + esc([o.world, dayOf(m.at).replace(/-/g, '.')].filter(Boolean).join(' · ')) + '</span></div>'
      + (call ? '<p>' + esc(arkName(x.pid)) + ' 수치 ' + (+k.n) + '%. 비상 안정화실로 이송합니다. 전속 가이드는 즉시 출석 바랍니다.</p><button type="button" data-arkgo>비상 안정화실로 가기</button>'
        : row('대상', arkName(x.pid)) + row('전속 가이드', arkName(me)) + row((o.mt_name || '수치'), (+k.n) + '% · ' + arkStage(+k.n)) + (k.sync !== '' && k.sync != null ? row('동기화율', k.sync + '%') : '') + '<p>' + esc(k.note || '') + '</p>') + '</div>';
  }
  function arkRooms(r) { var x = roomInfo(r), me = roomMe(r); return roomList().filter(function (y) { return !y.group && !y.self && y.pid === x.pid && roomMe(y.id) === me; }).map(function (y) { return y.id; }).concat([r]).filter(function (v, i, a) { return a.indexOf(v) === i; }); }
  function arkAway(r) {        // 임무 나가 있으면 { id(방), m(기록) }
    var best = null;
    arkRooms(r).forEach(function (id) { var ch = (stores[id] || {}).chat || []; for (var i = ch.length - 1; i >= 0; i--) { var k = ch[i].ark; if (k && (k.k === 'out' || k.k === 'back') && !ch[i].hid) { if (!best || ch[i].at > best.m.at) best = { id: id, m: ch[i] }; break; } } });
    return best && best.m.ark.k === 'out' ? best : null;
  }
  async function arkBack(r, w) {        // 돌아옴: 나갔던 방에 기록을 남기고 바로 답을 받음 (다른 기기가 먼저 했으면 안 함)
    var row = { id: uid('m'), from: 'me', text: '', at: stamp(), dev: DEV, ark: { k: 'back' } }, did = false;
    try {
      var d = await Core.modifyJSON(RP(w.id), EMPTY(), function (d) { norm(d); did = false; var l = d.chat.filter(function (x) { return x.ark && (x.ark.k === 'out' || x.ark.k === 'back'); }).pop(); if (l && l.ark.k === 'out') { if (l.ark.bad && Date.parse(l.ark.until || 0) <= Date.now()) row.ark.bad = true; else delete row.ark.bad; d.chat.push(row); did = true; } return d; }, '복귀');
      setStore(w.id, d); if (room === w.id) { store = stores[w.id]; renderChat(true); }
      if (did) fire(w.id, true);
    } catch (e) { fail(e); }
  }
  var arkTick = false;
  setInterval(async function () {
    if (!ready || arkTick || document.visibilityState !== 'visible') return;
    var seen = {}, w = null, t = Date.now();
    roomList().forEach(function (x) { if (w || x.group || x.self || !mtOf(x.id) || hidRoom(x.id)) return; var a = arkAway(x.id); if (a && Date.parse(a.m.ark.until || 0) <= t && !busyR[a.id]) w = a; });
    if (!w) return; arkTick = true; try { await arkBack(w.id, w); } finally { setTimeout(function () { arkTick = false; }, 30000); }
  }, 15000);
  function arkWave(cv, n) {        // 관제 화면 파형: 결이 여러 겹으로 흐름. 수치가 높을수록 크고 빠르고 거칠게. 창이 닫히면 멈춤
    var g = cv.getContext('2d'), v = (n || 0) / 100, rough = Math.max(0, (v - .45) / .55), D = Math.min(2, devicePixelRatio || 1), W = 0, H = 0, ph = 2, last = 0, c = n >= 80 ? '255,122,108' : n >= 50 ? '247,190,104' : '127,227,220', L = 11;
    (function draw(t) {
      if (!cv.isConnected) return;
      requestAnimationFrame(draw);
      if (t - last < 15) return;
      var w = cv.clientWidth, h = cv.clientHeight; if (w !== W || h !== H) { W = w; H = h; cv.width = w * D; cv.height = h * D; }
      ph += Math.min(50, t - last) / 1000 * (.55 + v * 2.2); last = t;
      g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); g.lineJoin = 'round';
      for (var k = 0; k < L; k++) {
        var z = (k + 1) / L, top = k === L - 1; g.strokeStyle = top ? 'rgba(240,255,253,.95)' : 'rgba(' + c + ',' + (.06 + z * .42) + ')'; g.lineWidth = top ? 1.8 : 1; g.beginPath();
        for (var x = 0; x <= W; x += 2) {
          var q = x / W * Math.PI * 2 * (1.9 + v * 1.6 + z * .28) - ph + (1 - z) * .5, y = Math.sin(q) * .65 + Math.sin(q * .47 + 1 - ph * .2) * .35 + rough * .4 * Math.sin(q * 3.1 - ph * .8 + z);
          y = H / 2 - y * (.2 + z * .8) * (.34 + v * .5) * (H / 2 - 4); if (x) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.stroke();
      }
    })(16);
  }
  function arkAct(k) {
    var r = room, x = roomInfo(r), v = mtOf(r); if (!v) return;
    var aw = arkAway(r), sy = arkSync(arkWho(r));
    if (k === 'guide' || k === 'ward') {        // 만나야 되는 일: 이어진 현실방으로 (없으면 새로 만듦)
      var go = function () { if (k === 'guide') arkBox('g'); else { closeLayer(); send({ ark: { k: 'ward' } }); } };
      if (x.face) { go(); return; }
      closeLayer();
      Promise.resolve(switchPair()).then(function () {
        var n = 0, w = setInterval(function () { if (room !== r && roomInfo(room).face) { clearInterval(w); setTimeout(function () { if (mtOf(room)) go(); }, 250); } else if (++n > 40) clearInterval(w); }, 100);
      }); return;
    }
    closeLayer();
    if (k === 'back') { arkBack(r, aw); return; }
    if (k === 'check') { send({ ark: { k: 'check', n: v.n, sync: sy, note: arkNote(v.n, sy) } }); return; }
    send({ ark: k === 'out' ? Object.assign({ k: 'out', until: stamp(new Date(Date.now() + (12 + Math.random() * 28) * 60000)) }, Math.random() < .12 + (v.n || 0) * .006 ? { bad: true } : {}) : { k: 'burst' } });
  }
  function arkInfo(o) {        // 상태창 정보: '항목: 값' 한 줄씩. 비어 있으면 캐릭터 설정에서 같은 항목을 찾아 씀
    var t = o.mt_info || '', own = !!t.trim(), out = { rows: [], sign: [] };
    (own ? t : ((o.prompt || {}).character || '')).split('\n').forEach(function (l) {
      var m = /^[\s\-*•]*([^:：]{1,12}?)\s*[:：]\s*(.+?)\s*$/.exec(l); if (!m) return;
      var k = m[1].replace(/\*/g, '').trim(), v = m[2].replace(/\*/g, '').trim(), g = /^징조\s*(\d+)/.exec(k);
      if (g) { out.sign.push([+g[1], v]); return; }
      if (/^코드\s*네임$/.test(k)) return;        // 위에 이름으로 뜸
      if (k === '등급' && !out.grade) { out.grade = v; return; }
      if (own || (/^(속성|능력|능력명|소속)$/.test(k) && v.length <= 24)) out.rows.push([k, v]);
    });
    out.sign.sort(function (a, b) { return b[0] - a[0]; });
    return out;
  }
  // ------------------------------------------------------------ 세계관 익명 게시판
  var BOARD = 'data/board.json', bdData = null, bdBusy = {};
  function board(r, still) {
    var w = arkWho(r).world; if (!w) return;
    var box = full(w), F = $('.full', layer), cur = '', back = $('.back', layer); F.classList.add('bdv'); if (still) F.classList.add('still'); inGo(r, F); syncBar();
    var live = function () { return F.isConnected; }, list = function () { return ((((bdData || {}).worlds || {})[w]) || []).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; }); }, get = function (id) { return list().find(function (x) { return x.id === id; }); };
    $('.top', F).insertAdjacentHTML('beforeend', inTabs(r, 'bd'));
    var CATS = ['잡담', '질문', '썰', '불만', '목격담', '찾습니다'], cat = '', pg = 0, PER = 15;
    var crumb = function (t, re) { return '<div class="inw"><h2>' + t + '</h2>' + (re ? '<button type="button" class="bdt" data-bd="re"' + (bdBusy[w] ? ' disabled' : '') + '>' + (bdBusy[w] ? '받는 중' : '새 글 받기') + '</button>' : '') + '</div>'; };
    var ups = function (x) { return (+x.up || 0) + (x.liked ? 1 : 0); };
    var when = function (at) { return igRecent(at) || inDate(at).slice(0, 5).replace('-', '.'); };
    var mine = function () { return list().filter(function (x) { return !cat || (x.cat || '잡담') === cat; }); };
    var drawList = function () {
      cur = ''; var l = mine(), np = Math.max(1, Math.ceil(l.length / PER)); pg = Math.min(pg, np - 1);
      box.innerHTML = crumb('익명게시판', true) + '<div class="bdtab">' + [''].concat(CATS).map(function (q) { return '<button type="button" data-cat="' + q + '" aria-pressed="' + (q === cat) + '">' + (q || '전체') + '</button>'; }).join('') + '</div>'
        + l.slice(pg * PER, pg * PER + PER).map(function (x) { return '<button type="button" class="bdr" data-id="' + esc(x.id) + '"><b>' + esc(x.title) + '</b><span>' + esc(String(x.body || '').replace(/\s+/g, ' ')) + '</span><small><em>' + esc(x.cat || '잡담') + '</em>' + (x.role ? '<i class="rl">' + esc(x.role) + '</i>' : '') + (x.me ? '<i>내 글</i>' : '') + '<i>' + when(x.at) + '</i><i>추천 ' + ups(x) + '</i><i>댓글 ' + (x.comments || []).length + '</i></small></button>'; }).join('') + (l.length ? '' : '<p class="bdno">' + (bdBusy[w] ? '글을 불러오는 중입니다' : '등록된 글이 없습니다') + '</p>')
        + (np > 1 ? '<div class="bdpg">' + Array.from({ length: np }, function (_, i) { return '<button type="button" data-pg="' + i + '" aria-pressed="' + (i === pg) + '">' + (i + 1) + '</button>'; }).join('') + '</div>' : '') + '<i class="bdsp"></i>';
      if (!$('.bdfab', F)) box.insertAdjacentHTML('afterend', '<button type="button" class="bdfab" data-bd="wr">글쓰기</button>');
    };
    var drawPost = function (keep) {
      var x = get(cur); if (!x) { drawList(); return; } nofab();
      var no = 0, old = $('.bdin textarea', F), txt = old ? old.value : '';
      box.innerHTML = '<article class="bdp"><em>' + esc(x.cat || '잡담') + '</em><h3>' + esc(x.title) + '</h3><small>' + (x.role ? '<i class="rl">' + esc(x.role) + '</i>' : '') + (x.me ? '내 글' : '익명') + '<i>' + when(x.at) + '</i></small><p>' + esc(x.body) + '</p><div><button type="button" data-bd="up" aria-pressed="' + !!x.liked + '">추천 ' + ups(x) + '</button><button type="button" data-bd="del">삭제</button></div></article>'
        + (x.comments || []).map(function (c) { var op = c.op || (c.me && x.me); return '<div class="bdc' + (op ? ' op' : '') + '"><b>' + (op ? '글쓴이' : c.me ? '나' : '익명' + (++no)) + '</b>' + (c.role || (op && x.role) ? '<i class="rl">' + esc(c.role || x.role) + '</i>' : '') + '<small>' + when(c.at) + '</small><p>' + esc(c.text) + '</p></div>'; }).join('') + (bdBusy[x.id] ? '<div class="bdc wait"><i></i><i></i><i></i></div>' : '');
      if (!$('.bdin', F)) { box.insertAdjacentHTML('afterend', '<form class="bdin"><textarea rows="1" maxlength="300" aria-label="댓글" placeholder="익명으로 댓글 입력"></textarea><button type="submit">등록</button></form>'); $('.bdin', F).onsubmit = function (e) { e.preventDefault(); var t = $('.bdin textarea', F), q = t.value.trim(); if (!q) return; t.value = ''; comment(q); }; }
      if (txt) $('.bdin textarea', F).value = txt;
      if (!keep) box.scrollTop = 0;
    };
    var draw = function (keep) { if (!live()) return; if (cur === 'wr') return; if (cur) drawPost(keep); else { var y = box.scrollTop; drawList(); if (keep) box.scrollTop = y; } };
    var listY = 0, nofab = function () { var f = $('.bdfab', F); if (f) f.remove(); };
    var gone = function () { var f = $('.bdin', F); if (f) f.remove(); };
    var wait = 0, save = async function (fn) {        // 화면부터 바로 바꾸고 저장은 뒤에서. 저장이 안 되면 원래대로
      var put = function (d) { d.worlds = d.worlds || {}; d.worlds[w] = d.worlds[w] || []; fn(d.worlds[w]); return d; };
      bdData = put(JSON.parse(JSON.stringify(bdData || {}))); draw(true); wait++;
      try { var d = await Core.modifyJSON(BOARD, {}, function (x) { put(x); x.updated_at = stamp(); return x; }, '게시판'); if (!--wait && d) { bdData = d; draw(true); } return true; }
      catch (e) { wait--; fail(e); try { bdData = (await Core.readJSON(BOARD, {})).data || {}; } catch (x) {} draw(true); return false; }
    };
    var ask = async function (act, key) {
      if (bdBusy[key]) return; bdBusy[key] = true; draw(true); var was = (bdData || {}).updated_at, res;
      try { res = await Core.runAI('board', { room: r, date: act }); } catch (e) { res = 'failure'; }
      if (res === 'success') { try { bdData = await Core.reloadUntilChanged(BOARD, {}, was, 3) || bdData; } catch (e) {} }
      delete bdBusy[key]; if (live()) { if (res === 'failure') toast('글을 못 불러왔습니다'); draw(true); }
    };
    var myRole = (function () {        // 내 프로필에서 직군 찾기: '가이드' · '센티넬' ('S급 가이드'처럼 등급 옆에 붙은 걸 먼저)
      var me = roomMe(r), t = me === 'me' ? String((cfg.prompt || {}).user || '') : String(((cfg.personas || {})[String(me).slice(3)] || {}).info || ''), m = /급[^\n,.]{0,12}?(가이드|센티넬)/.exec(t) || /(가이드|센티넬)/.exec(t);
      return m ? m[1] : '';
    })();
    var comment = async function (v) { var id = cur; if (await save(function (l) { var x = l.find(function (q) { return q.id === id; }); if (x) (x.comments = x.comments || []).push({ id: uid('bc'), at: stamp(), text: v, me: true, role: myRole }); })) { box.scrollTop = box.scrollHeight; ask('post:' + id, id); } };
    var write = function () {
      cur = 'wr'; nofab(); var cats = CATS, c = cats[0];
      box.innerHTML = crumb('글쓰기') + '<form class="bdw"><div class="bdcat">' + cats.map(function (q, i) { return '<button type="button" data-c="' + q + '" aria-pressed="' + !i + '">' + q + '</button>'; }).join('') + '</div><input maxlength="60" aria-label="제목" placeholder="제목"><textarea maxlength="900" aria-label="내용" placeholder="내용"></textarea><button type="submit">등록</button></form>';
      var f = $('.bdw', box); $('.bdcat', f).onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; c = b.dataset.c; f.querySelectorAll('[data-c]').forEach(function (q) { q.setAttribute('aria-pressed', q === b); }); };
      f.onsubmit = async function (e) {
        e.preventDefault(); var t = $('input', f).value.trim(), b = $('textarea', f).value.trim(); if (!t) { toast('제목을 넣어 주세요'); return; }
        var bt = $('button[type=submit]', f); bt.disabled = true; var id = uid('bp');
        cur = id; if (await save(function (l) { l.push({ id: id, at: stamp(), cat: c, title: t, body: b, me: true, role: myRole, up: 0, comments: [] }); })) ask('post:' + id, id); else { cur = 'wr'; bt.disabled = false; }
      };
    };
    back.onclick = function () { if (cur) { gone(); drawList(); box.scrollTop = listY; } else slideClose(); };
    F.addEventListener('click', function (e) {
      if (cur && e.target.closest('[data-in=bd]')) { haptic(); gone(); drawList(); box.scrollTop = 0; return; }        // 글 안에서 '게시판'을 누르면 목록으로
      var p = e.target.closest('.bdr'), b = e.target.closest('[data-bd]'), tb = e.target.closest('[data-cat]'), pn = e.target.closest('[data-pg]');
      if (tb) { haptic(); cat = tb.dataset.cat; pg = 0; drawList(); return; } if (pn) { haptic(); pg = +pn.dataset.pg; drawList(); box.scrollTop = 0; return; }
      if (p) { gone(); cur = p.dataset.id; listY = box.scrollTop; drawPost(); return; } if (!b) return; haptic(); var k = b.dataset.bd, id = cur;
      if (k === 're') ask('new', w); else if (k === 'wr') write();
      else if (k === 'up') { var lk = !(get(id) || {}).liked; save(function (l) { var x = l.find(function (q) { return q.id === id; }); if (x) x.liked = lk; }); }
      else if (k === 'del') { gone(); cur = ''; save(function (l) { var i = l.findIndex(function (q) { return q.id === id; }); if (i >= 0) l.splice(i, 1); }); }
    });
    drawList();
    Core.readJSON(BOARD, {}).then(function (x) { bdData = x.data || {}; draw(true); var m = (bdData.made || {})[w]; if (!m || Date.now() - Date.parse(m) > 12 * 36e5) ask('new', w); }).catch(fail);        // 처음이거나 반나절 지났으면 새 글을 받아 옴
  }
  function arkTone(n) { return n >= 80 ? 'hot' : n >= 50 ? 'warm' : ''; }
  function inTabs(r, on) {        // 인트라넷 위 메뉴: 현황 · 게시판
    var a = mtOf(r) ? [['st', '현황']] : []; if (arkWho(r).world) a.push(['bd', '게시판']);
    return a.length > 1 ? '<nav class="inm">' + a.map(function (q) { return '<button type="button" data-in="' + q[0] + '" aria-pressed="' + (q[0] === on) + '">' + q[1] + '</button>'; }).join('') + '</nav>' : '';
  }
  function inGo(r, F) {        // 메뉴 누르면 그 화면으로 (옆에서 또 밀려 나오지 않게)
    F.addEventListener('click', function (e) { var b = e.target.closest('[data-in]'); if (!b || b.getAttribute('aria-pressed') === 'true') return; haptic(); if (b.dataset.in === 'bd') board(r, true); else arkBox('', true); });
  }
  function inDate(at) { var d = new Date(at), z = function (q) { return String(q).padStart(2, '0'); }; return z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); }
  function arkLog(r) {        // 실제로 있었던 일만: [때, 구분, 그 뒤 수치]
    var all = []; arkRooms(r).forEach(function (id) { ((stores[id] || {}).chat || []).forEach(function (m) { if (!m.hid && (m.ark || typeof m.mt === 'number')) all.push(m); }); });
    all.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    return all.map(function (m, i) { if (!m.ark) return null; var n = m.ark.n; for (var k = i + 1; n == null && k < all.length && !all[k].ark; k++) n = all[k].mt; return [m.at, arkLabel(m.ark), n]; }).filter(Boolean).slice(-6).reverse();
  }
  function arkBox(step, still) {        // 상태창: 인트라넷의 센티넬 현황
    var v = mtOf(room); if (!v) return;
    var r = room, x = roomInfo(r), me = roomMe(r), o = arkWho(r), n = v.n, aw = arkAway(r), sy = arkSync(o), inf = arkInfo(o), sg = inf.sign.find(function (q) { return n >= q[0]; }), lg = arkLog(r), dis = function (c) { return c ? ' disabled' : ''; };
    var box = full(o.world || pname(x.pid)), F = $('.full', layer), row = function (a, b) { return '<div><dt>' + esc(a) + '</dt><dd>' + esc(b) + '</dd></div>'; };
    F.classList.add('bdv'); if (still) F.classList.add('still'); inGo(r, F);
    $('.top', F).insertAdjacentHTML('beforeend', inTabs(r, 'st'));
    box.innerHTML = '<div class="mon ' + arkTone(n) + '"><canvas aria-hidden="true"></canvas><div aria-label="' + esc(v.name) + '"><strong>' + (n == null ? '-' : n) + '</strong><p><b>' + arkStage(n) + '</b>' + (sg ? '<span>' + esc(sg[1]) + '</span>' : '') + '</p></div></div>'
      + '<div class="inw"><h2>' + esc(arkName(x.pid)) + '</h2>' + (inf.grade ? '<span>' + esc(inf.grade) + '</span>' : '') + '</div>'
      + '<dl class="ina">' + inf.rows.map(function (q) { return row(q[0], q[1]); }).join('') + row('전속 가이드', arkName(me)) + (sy !== '' ? row('동기화율', sy + '%') : '') + (aw || n >= 80 ? row('근무 상태', aw ? '임무 중' : '임무 제한') : '') + '</dl>'
      + (lg.length ? '<section class="ins"><h3>기록</h3>' + lg.map(function (q) { return '<div><small>' + inDate(q[0]) + '</small><b>' + esc(q[1]) + '</b><span>' + (q[2] == null ? '' : q[2] + '%') + '</span></div>'; }).join('') + '</section>' : '');
    var AI = { out: '<path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>', back: '<path d="M19 12H6M11 6.5L5.5 12l5.5 5.5"/>', ward: '<path d="M12 3.5l7 3v5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9v-5zM12 8.5v7M8.5 12h7"/>', guide: '<path d="M12 19.5s-7.5-4.5-7.5-9.7A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5c0 5.2-7.5 9.7-7.5 9.7z"/>', check: '<path d="M3.5 12.5h4l2.3-5.5 3.8 11 2.3-5.5h4.6"/>', burst: '<path d="M13 3.5L6 13.5h5l-1 7 7-10h-5z"/>' };
    var ab = function (k, t, d) { return '<button type="button" data-ak="' + k + '"' + dis(d) + '><svg viewBox="0 0 24 24">' + AI[k] + '</svg>' + t + '</button>'; };
    box.insertAdjacentHTML('afterend', '<div class="arka' + (step === 'g' ? ' gd' : '') + '"><div>' + (step === 'g' ? ARK_T.map(function (t) { return '<button type="button" data-gt="' + t + '">' + t + '</button>'; }).join('')
      : (aw ? ab('back', '복귀') : n >= 80 ? ab('ward', '안정화실') : ab('out', '임무')) + ab('guide', '가이딩', aw) + ab('check', '검진', aw || n == null) + ab('burst', '폭주', aw)) + '</div></div>');
    arkWave($('canvas', box), n); syncBar();
    $('.arka', F).onclick = function (e) {
      var t = e.target.closest('button'); if (!t || t.disabled) return; haptic();
      if (t.dataset.gt) { closeLayer(); send({ ark: { k: 'guide', t: t.dataset.gt } }); } else arkAct(t.dataset.ak);
    };
  }
  function renderMeter() {        // 이름 밑에 수치 한 줄. 누르면 상태창
    var v = mtOf(room), b = $('#mtb'), V = $('#vChat'), skin = !!v && arkWho(room).mt_skin !== 'off';
    V.classList.toggle('mton', !!v);
    if (V.classList.contains('ark') !== skin) { V.classList.toggle('ark', skin); syncBar(); }
    if (!v) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.id = 'mtb'; b.onclick = function () { haptic(); arkBox(); }; $('#topName').after(b); }
    b.className = 'mtb ' + arkTone(v.n); b.setAttribute('aria-label', v.name + (v.n == null ? '' : ' ' + v.n + '%'));
    b.textContent = (v.n == null ? '' : v.n + '% ') + (arkAway(room) ? '임무 중' : arkStage(v.n));
  }
  function renderState() { renderState0(); renderMeter(); }
  function renderState0() {        // 현실방(한 줄): 지금 상태(시각 · 장소 · 의상 · 자세 · 상황)를 위에 접어 두기
    var x = roomInfo(room), bar = $('#fst');
    var sm = x.face && !x.novel ? store.chat.slice().reverse().find(function (m) { return m.state && m.state.length && !m.hid; }) : null;
    if (!sm) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'fst'; bar.className = 'fst'; log.before(bar); }
    var kv = {}; sm.state.forEach(function (p) { kv[p[0]] = p[1]; });
    var head = [kv['장소'], kv['시각']].filter(Boolean).join(' · ') || '지금 상태';
    var rest = sm.state.filter(function (p) { return p[0] !== '장소' && p[0] !== '시각' && p[0] !== '제목' && p[0] !== '분위기'; });
    var af = affOf(room); if (af) rest = rest.concat([['호감', af + '']]);
    bar.dataset.id = sm.id;
    bar.innerHTML = '<button type="button" class="fsth"><span></span><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button><div class="fstb">' + rest.map(function (p) { return '<div><b>' + esc(p[0]) + '</b><span>' + esc(p[1]) + '</span></div>'; }).join('') + '</div>';
    bar.querySelector('.fsth span').textContent = head;
    bar.classList.toggle('open', !!renderState.open);
    bar.querySelector('.fsth').onclick = function () { renderState.open = !renderState.open; bar.classList.toggle('open', renderState.open); };
    bar.querySelector('.fstb').onclick = function () {        // 펼친 내용 누르면 고치기
      var m0 = find(bar.dataset.id); if (!m0) return;
      var txt = (m0.state || []).map(function (p) { return p[0] + ': ' + p[1]; }).join('\n');
      editBox('상태 고치기', txt).then(function (v) { if (v == null) return; var ns = v.split('\n').map(function (ln) { var i = ln.indexOf(':'); return i > 0 ? [ln.slice(0, i).trim(), ln.slice(i + 1).trim()] : null; }).filter(function (p) { return p && p[0] && p[1]; }); change(m0.id, function (y) { if (ns.length) y.state = ns; else delete y.state; }); });
    };
  }
  var rcWait = false;
  function edKeep() {          // 말풍선을 그 자리에서 고치는 중이면: 맨 아래로 끌려가지 않게 하고, 고치는 칸이 (키보드에 가려지지 않게) 보이는 데 있게만 맞춤
    var ed = log.querySelector('.ined'); if (!ed) return false;
    var a = ed.getBoundingClientRect(), b = log.getBoundingClientRect();
    if (a.bottom > b.bottom - 8) log.scrollTop += Math.min(a.bottom - b.bottom + 8, a.top - b.top - 8); else if (a.top < b.top + 8) log.scrollTop -= b.top + 8 - a.top;
    return true;
  }
  function renderChat(jump) {
    if (log.querySelector('.ined')) { rcWait = true; if (CALL) renderCall(); return; }        // 고치는 중에는 다시 그리지 않음 (칸이 사라지고 자리가 튐). 끝나면 그때 그림
    if (curTab === 'vChat' && document.visibilityState === 'visible') markRead(room);
    try { renderState(); } catch (e) {} setTimeout(updSend, 0);
    var near = log.scrollHeight - log.scrollTop - log.clientHeight < 140;
    var all = store.chat.filter(function (x) { return !x.hid; }), from = Math.max(0, all.length - shown), rows = all.slice(from), info = roomInfo(room), busy = busyR[room] && !waitR[room] && pendingIn(room);
    $('#fChat').classList.toggle('busy', !!busyR[room]);      // 답 쓰는 동안 전송 버튼에 로딩
    var lastAiN = null; if (info.novel) { for (var li = all.length - 1; li >= 0; li--) { if (all[li].regen || all[li].cont) continue; if (all[li].from === 'ai' && vis(all[li].text)) { lastAiN = all[li]; } break; } }
    var h = [];
    if (from > 0) h.push('<div class="more">이전 대화</div>');
    var lastDay = from > 0 ? dayOf(all[from - 1].at) : '';
    var lastMe = null; for (var k = all.length - 1; k >= 0; k--) if (all[k].from === 'me') { lastMe = all[k]; break; }
    var unq = function (t) { return String(t).replace(/^\s*["“”]+\s*/, '').replace(/\s*["“”]+\s*$/, ''); };      // 현실방 말풍선엔 따옴표 없이
    if (info.face && !info.novel) rows = rows.map(function (m) { var t = vis(m.text || ''); if (!t || m.img || m.sticker || m.money || ACT_RE.test(t.trim()) || !/["“”]/.test(t)) return m; var parts = t.split(/(\*[^*\n]+\*)/).map(function (x) { return /^\*[^*\n]+\*$/.test(x) ? x : unq(x); }); return Object.assign({}, m, { text: parts.join(' ').replace(/\s{2,}/g, ' ').trim(), _src: m._src || m }); });
    if (!info.novel) rows = [].concat.apply([], rows.map(function (m) {        // *행동* 섞인 말: 행동은 가운데 줄, 말은 말풍선으로 나눠서
      var t = vis(m.text || '');
      if (m.img || m.sticker || m.money || m.reply || m.igStory != null || m.igPost != null || !/\*[^*\n]+\*/.test(t) || ACT_RE.test(t.trim()) || PHOTO_RE.test(t)) return [m];
      var segs = t.split(/(\*[^*\n]+\*)/).map(function (x) { return x.trim(); }).filter(function (x) { return x && x.replace(/\*/g, '').trim(); });
      if (segs.length < 2) return [m];
      return segs.map(function (sg, k) { var o = Object.assign({}, m, { text: sg, _src: m }); if (k < segs.length - 1) { delete o.react; delete o.fav; delete o.bm; } return o; });
    }));
    rows.forEach(function (m, i) {
      var prev = i ? rows[i - 1] : (from ? all[from - 1] : null), next = rows[i + 1];
      var d = dayOf(m.at);
      if (d !== lastDay) { if (!info.face) h.push('<div class="day">' + dayLabel(d) + '</div>'); lastDay = d; prev = null; }   // 현실방엔 날짜 줄 없음
      if (m.regen) return;
      if (m.call && !m.callEnd) return;                // 통화 대사는 채팅에 안 띄움 (통화 기록 카드로)
      if (m.ring) { if (all.some(function (x) { return x.call === m.ring; })) return; h.push('<div class="row him callrow" id="m-' + esc(m.id) + '"><div class="col"><div class="b callb"><button type="button" class="callcard" data-callback="1"><svg viewBox="0 0 24 24"><path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/></svg><span><b>음성통화</b><small>부재중</small></span></button></div></div><div class="meta"><span>' + timeLabel(m.at) + '</span></div></div>'); return; }
      if (m.callEnd && (m.callEnd.missed || all.some(function (x) { return x.incoming && x.call === m.callEnd.id; }))) { h.push('<div class="row him callrow" id="m-' + esc(m.id) + '"><div class="col"><div class="b callb"><button type="button" class="callcard" ' + (m.callEnd.missed ? 'data-callback="1"' : 'data-callv="' + esc(m.callEnd.id) + '"') + '><svg viewBox="0 0 24 24"><path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/></svg><span><b>음성통화</b><small' + (m.callEnd.missed ? ' class="miss"' : '') + '>' + (m.callEnd.missed ? '부재중' : mmss(m.callEnd.sec || 0)) + '</small></span></button></div></div><div class="meta"><span>' + timeLabel(m.at) + '</span></div></div>'); return; }
      if (m.callEnd) { h.push('<div class="row ' + (m.from === 'me' ? 'me' : 'him') + ' callrow" id="m-' + esc(m.id) + '"><div class="col"><div class="b callb"><button type="button" class="callcard" data-callv="' + esc(m.callEnd.id) + '"><svg viewBox="0 0 24 24"><path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/></svg><span><b>음성통화</b><small>' + (m.callEnd.sec ? mmss(m.callEnd.sec) : '취소') + '</small></span></button></div></div><div class="meta"><span>' + timeLabel(m.at) + '</span></div></div>'); return; }
      if (m.cont && info.face) return;
      if (m.sceneStart) { h.push('<div class="day skipline scend scstart" data-id="' + esc(m.id) + '" data-scnote="' + esc(m.id) + '" id="m-' + esc(m.id) + '">장면 시작' + (m.apart ? ' · 따로' : '') + (m.place ? '<em class="scnote scpln">' + esc(m.place) + '</em>' : '') + (m.note ? '<em class="scnote">' + esc(m.note) + '</em>' : '') + '</div>'); return; }
      if (m.sceneEnd) { h.push('<div class="day skipline scend" data-id="' + esc(m.id) + '" data-scnote="' + esc(m.id) + '" id="m-' + esc(m.id) + '">장면 끝' + (m.note ? '<em class="scnote">' + esc(m.note) + '</em>' : '') + '</div>'); return; }
      if (m.ark && (m.ark.k === 'check' || m.ark.k === 'call')) { h.push(arkCard(m)); return; }
      if (m.ark) { h.push('<div class="day skipline arkline" data-id="' + esc(m.id) + '" id="m-' + esc(m.id) + '"><svg viewBox="0 0 24 24"><path d="M2.5 12.5h4l2.6-7 4.6 13 2.8-8 1.3 2h3.7"/></svg>' + esc(arkLabel(m.ark)) + '</div>'); return; }
      if (m.skip || m.cont) { h.push('<div class="day skipline" data-id="' + esc(m.id) + '" id="m-' + esc(m.id) + '"><svg viewBox="0 0 24 24">' + (m.skip ? '<circle cx="12" cy="12.5" r="7.5"/><path d="M12 8.5v4l2.5 2M10 3h4"/>' : '<path d="M6 6l6 6-6 6M13 6l6 6-6 6"/>') + '</svg>' + esc(m.skip || ('이어서 · ' + (m.contLabel || ''))) + '</div>'); return; }
      if (info.novel && m.illu && m.img) { h.push('<div class="row nvrow illurow" id="m-' + esc(m.id) + '"><div class="photo nvill' + (m.land ? ' land' : '') + '" data-img="' + esc(m.img) + '" data-id="' + esc(m.id) + '"></div></div>'); return; }      // 장면 삽화
      if (info.novel && !m.img && !PHOTO_RE.test(vis(m.text))) {          // 대면 방: 소설처럼 (사진·사진 설명은 카드로)
        var nt = vis(m.text); if (!nt) return;
        var stKV = (m.state || []).filter(function (kv) { return kv[0] !== '분위기'; }), stV = function (k) { var f = stKV.filter(function (kv) { return kv[0] === k; })[0]; return f ? f[1] : ''; };
        var stH = '';
        if (stKV.length) {
          var who = [], grp = {};
          stKV.forEach(function (kv) {
            if (['시각', '장소', '상황', '제목'].indexOf(kv[0]) >= 0) return;
            var k = String(kv[0]).replace('옷차림', '의상').replace('자세·위치', '자세'), mm = /^(.*\S)\s+(\S+)$/.exec(k), nm = mm ? mm[1] : '', fd = mm ? mm[2] : k;
            if (!grp[nm]) { grp[nm] = []; who.push(nm); } grp[nm].push([fd, kv[1]]);
          });
          var tw = mpTime(stV('시각')), n = 0, DSH = 'border-top:1px dashed rgba(40,80,120,.35)';
          var items = who.map(function (nm) { return grp[nm].map(function (fv) { n++; return '<div style="padding:2px 0;' + DSH + ';"><div style="font-size:clamp(6px,1.8vw,8px);color:#4a6f94;font-weight:800;letter-spacing:.08em;">' + ('0' + n).slice(-2) + ' · ' + esc((nm ? nm + ' ' : '') + fv[0]) + '</div><div style="font-size:clamp(8px,2.4vw,11px);color:#1f3a58;font-weight:600;line-height:1.35;">' + esc(fv[1]) + '</div></div>'; }).join(''); }).join('');
          var SCR = 'border-radius:6px;background:linear-gradient(180deg,#e6f2ff 0%,#cfe3f7 100%);border:1px solid #9fbfdc;box-shadow:inset 0 0 10px rgba(60,100,150,.3);color:#1f3a58;text-shadow:0 0 6px rgba(120,180,255,.75);';
          var BLK = 'border-radius:clamp(14px,4vw,24px);background:linear-gradient(180deg,#1b1b1f,#050506);border:1px solid #3a3a40;box-shadow:inset 0 1px 3px rgba(255,255,255,.12)';
          stH = '<div class="mp3w" data-stid="' + esc(m.id) + '" style="width:100%;max-width:none;margin:16px 0 30px;box-sizing:border-box;font-family:Pretendard,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all;">'
            + '<div style="position:relative;display:flex;align-items:center;gap:clamp(6px,2.4vw,14px);box-sizing:border-box;padding:clamp(8px,2.4vw,14px) clamp(10px,3vw,18px);border-radius:clamp(20px,6vw,34px);background:linear-gradient(180deg,#ffffff 0%,#f0f8ff 35%,#d6e8f7 65%,#f4faff 100%);border:1px solid #a9c6e0;box-shadow:0 3px 8px rgba(0,0,0,.35),inset 0 1px 0 #fff,inset 0 -2px 5px rgba(0,0,0,.2);">'
            + '<details class="mpd"' + (stOpen[m.id] ? ' open' : '') + ' style="flex-shrink:0;"><summary style="list-style:none;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;width:clamp(30px,10vw,52px);aspect-ratio:1/1;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffffff 0%,#eaf4ff 40%,#bcd6ee 100%);border:1px solid #a9c6e0;box-shadow:0 2px 3px rgba(0,0,0,.35),inset 0 -2px 3px rgba(0,0,0,.2);display:flex;align-items:center;justify-content:center;padding:0;margin:0;min-height:0;"><div style="width:56%;aspect-ratio:1/1;border-radius:50%;background:linear-gradient(180deg,#ffffff 0%,#d6e8f7 100%);border:1px solid #b4cde4;display:flex;align-items:center;justify-content:center;color:#3f5f80;font-size:clamp(9px,3vw,15px);font-weight:900;">▶</div></summary>'
            + '<div style="position:absolute;z-index:5;top:clamp(8px,2.4vw,14px);bottom:clamp(8px,2.4vw,14px);right:calc(clamp(10px,3vw,18px) + clamp(46px,13vw,68px) + clamp(6px,2.4vw,14px));left:calc(clamp(10px,3vw,18px) + clamp(30px,10vw,52px) + clamp(6px,2.4vw,14px));box-sizing:border-box;display:flex;flex-direction:column;padding:clamp(4px,1.2vw,7px) clamp(6px,2vw,12px);' + BLK + ';">'
            + '<div style="flex:1;min-height:0;display:flex;flex-direction:column;box-sizing:border-box;padding:clamp(4px,1.3vw,7px) clamp(6px,2vw,10px);' + SCR + '">'
            + '<div style="display:flex;justify-content:space-between;align-items:center;flex-shrink:0;font-size:clamp(7px,2.1vw,10px);font-weight:800;color:#3f6585;"><span class="mpback" style="cursor:pointer;padding:0 clamp(3px,1vw,6px);border:1px solid rgba(31,58,88,.5);border-radius:4px;color:#1f3a58;">◀ BACK</span><span>♪ STATUS</span></div>'
            + '<div class="mplist2" style="flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:#9fbfdc rgba(0,0,0,.08);margin-top:clamp(2px,.8vw,4px);">' + items + '</div></div></div></details>'
            + '<div style="flex:1;min-width:0;min-height:clamp(96px,28vw,124px);display:flex;flex-direction:column;box-sizing:border-box;padding:clamp(4px,1.2vw,7px) clamp(6px,2vw,12px);' + BLK + ',0 1px 0 rgba(255,255,255,.9);">'
            + '<div style="text-align:center;color:#e5e7eb;font-size:clamp(6px,1.9vw,9px);font-weight:800;letter-spacing:.18em;white-space:nowrap;">DIGITAL ♪MP3 PLAYER</div>'
            + '<div style="flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:clamp(2px,.8vw,4px);box-sizing:border-box;margin:clamp(2px,.8vw,4px) 0;padding:clamp(4px,1.3vw,7px) clamp(6px,2vw,10px);' + SCR + '">'
            + '<div style="display:flex;justify-content:space-between;gap:8px;font-size:clamp(7px,2.1vw,10px);font-weight:700;color:#3f6585;"><span style="flex-shrink:0;">▶ ' + esc(tw.t) + '</span><span style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(stV('장소')) + '</span></div>'
            + '<div style="font-size:clamp(10px,3.2vw,15px);font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">♪ ' + esc(stV('제목') || '지금 이 장면') + '</div>'
            + (stV('상황') ? '<div style="font-size:clamp(7px,2.1vw,10px);font-weight:600;color:#2a4a68;line-height:1.35;' + DSH + ';padding-top:clamp(2px,.8vw,4px);">' + esc(stV('상황')) + '</div>' : '')
            + '</div><div style="text-align:center;color:#e5e7eb;font-size:clamp(6px,1.9vw,9px);font-weight:800;letter-spacing:.2em;">MP3/FM</div></div>'
            + '<div data-stedit="' + esc(m.id) + '" style="cursor:pointer;flex-shrink:0;width:clamp(46px,13vw,68px);display:flex;flex-direction:column;align-items:center;gap:clamp(3px,1vw,6px);"><span style="font-size:clamp(14px,4.5vw,24px);line-height:1;color:#6a8aa8;text-shadow:0 1px 0 #fff;">❖</span>'
            + (tw.d ? '<span style="white-space:nowrap;padding:clamp(1px,.5vw,3px) clamp(5px,1.6vw,9px);border-radius:999px;background:linear-gradient(180deg,#2a2c31,#0e0f11);color:#e5e7eb;font-size:clamp(7px,2vw,10px);font-weight:800;font-family:ui-monospace,Menlo,monospace;letter-spacing:.05em;">' + esc(tw.d) + '</span>' : '')
            + '<span style="font-size:clamp(6px,1.8vw,8px);font-weight:900;letter-spacing:.12em;color:#4a6f94;">USB</span></div></div></div>';
        }
        var actH = (m === lastAiN && !busyR[room]) ? '<div class="nvact"><button type="button" data-nva="regen" aria-label="리롤"><svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4"/></svg></button><button type="button" data-nva="cont" aria-label="이어서 진행"><svg viewBox="0 0 24 24"><path d="M6 6l6 6-6 6M13 6l6 6-6 6"/></svg></button>' + (m.rc ? '<button type="button" data-nva="rc" data-mid="' + esc(m.id) + '" aria-label="영수증"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/></svg></button>' : '') + '<button type="button" data-nva="bm" data-mid="' + esc(m.id) + '" class="' + (m.bm ? 'on' : '') + '" aria-label="북마크"><svg viewBox="0 0 24 24"><path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.5a1 1 0 0 1 1-1z"/></svg></button><button type="button" data-nva="del" data-mid="' + esc(m.id) + '" aria-label="삭제"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button></div>' : '';
        h.push('<div class="row nvrow ' + (m.from === 'me' ? 'me' : 'him') + '" id="m-' + esc(m.id) + '"><div class="b nvb" data-id="' + esc(m.id) + '">' + novelHTML(nt) + ((m.react || m.fav) ? '<i class="fav">' + esc(m.react || '❤️') + '</i>' : '') + (m.bm ? '<i class="bmk"></i>' : '') + '</div>' + stH + actH + '</div>');
        return;
      }
      var act0 = vis(m.text).trim();
      if (!m.img && !m.sticker && !m.money && ACT_RE.test(act0)) {        // 행동 지문: 가운데 한 줄 (시각 같이)
        h.push('<div class="row actrow ' + (m.from === 'me' ? 'me' : 'him') + '" id="m-' + esc(m.id) + '"><div class="actl" data-id="' + esc(m.id) + '"><span>' + actNames(act0.slice(1, -1).trim(), m.from === 'me') + '</span></div></div>');
        return;
      }
      var first = !prev || isActM(prev) || prev.from !== m.from || (prev.who || '') !== (m.who || '') || dayOf(prev.at) !== d;
      var showT = !next || isActM(next) || next.from !== m.from || (next.who || '') !== (m.who || '') || next.at.slice(0, 16) !== m.at.slice(0, 16);
      var spk = info.group ? (m.who || info.members[0]) : (info.pid || 'main');
      var me = m.from === 'me', t = vis(m.text), body;
      var heart = ((m.react || m.fav) ? '<i class="fav">' + esc(m.react || '❤️') + '</i>' : '') + (m.bm ? '<i class="bmk"></i>' : '');
      var parts = [];
      if (m.sticker) parts.push('<div class="stk" data-id="' + esc(m.id) + '">' + (m.reply ? '<div class="quote" data-qgo="' + esc(m.reply.id) + '"><b>' + esc(m.reply.who) + '</b><span>' + esc(m.reply.text) + '</span></div>' : '') + stkImg(m.sticker) + heart + '</div>');
      if (m.img) parts.push('<div class="photo' + (m.land ? ' land' : '') + '" data-img="' + esc(m.img) + '" data-id="' + esc(m.id) + '">' + heart + '</div>');
      var pm = PHOTO_RE.exec(t), sc = SHARE_RE.exec(t);
      if (sc) parts.push(shareCard(sc[1], sc[2], m, heart));
      else if (pm) parts.push('<div class="pcard" data-id="' + esc(m.id) + '">' + heart + '<svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.2-2h5l1.2 2h1.8A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.3"/></svg><span>' + esc(pm[1]) + '</span></div>');
      else if (t && /\*[^*\n]+\*/.test(t) && !m.reply && m.igStory == null && m.igPost == null) {      // 행동 지문: *…* 는 별표 없이 따로 한 줄 말풍선
        var segs = t.split(/(\*[^*\n]+\*)/).map(function (x) { return x.trim(); }).filter(Boolean);
        segs.forEach(function (sg, si) { var act = /^\*[^*\n]+\*$/.test(sg), tx = act ? sg.slice(1, -1).trim() : sg.replace(/^\*+|\*+$/g, '').trim(); if (tx) parts.push('<div class="b' + (act ? ' act' : '') + '" data-id="' + esc(m.id) + '">' + (act ? esc(tx) : linky(tx)) + (si === segs.length - 1 ? heart : '') + '</div>'); });
      }
      else if (t) parts.push('<div class="b" data-id="' + esc(m.id) + '">' + igQuote(m) + (m.reply ? '<div class="quote" data-qgo="' + esc(m.reply.id) + '"><b>' + esc(m.reply.who) + '</b><span>' + esc(m.reply.text) + '</span></div>' : '') + linky(t) + heart + '</div>');
      else if (m.omok) parts.push(omokHTML(m));
      else if (m.money) parts.push(moneyHTML(m, me));
      else if (!m.img && !m.sticker) parts.push('<div class="ooc" data-id="' + esc(m.id) + '">OOC</div>');
      body = '<div class="col">' + (!me && first ? '<div class="nm">' + esc(pname(spk)) + '</div>' : '') + parts.join('') + '</div>';
      var unr = me && !busy && (!store.answered_upto || m.at > store.answered_upto) && vis(m.text + (m.img || m.money || m.sticker ? 'x' : '')) ? '<span class="unr">1</span>' : '';
      if (roomInfo(room).face) { showT = false; unr = ''; } if (roomInfo(room).self) unr = '';        // 현실방: 말풍선마다 시각 안 붙임
      var meta = (showT || unr) ? '<div class="meta">' + unr + (showT ? '<span>' + timeLabel(m.at) + '</span>' : '') + '</div>' : '';
      var retry = me && failed[m.id] && (m._src || m) === lastMe ? '<button class="retry" type="button" data-retry="1" aria-label="다시 요청"><svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4"/></svg></button>' : '';
      var pic = !me ? '<div class="pic">' + (first ? '<div class="av" data-pid="' + esc(spk) + '"></div>' : '') + '</div>' : '';
      h.push('<div class="row ' + (me ? 'me' : 'him') + (first ? ' first' : '') + (m.sz === 'big' ? ' szb' : m.sz === 'small' ? ' szs' : '') + '" id="m-' + esc(m.id) + '">' + pic + body + meta + retry + '</div>');
    });
    var vi = !busy && verInfo();
    if (vi) { var vk = vi.vs.indexOf(vi.cur); h.push('<div class="verpg"><button type="button" data-ver="-1"' + (vk ? '' : ' disabled') + ' aria-label="이전 답"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><span>' + (vk + 1) + ' / ' + vi.vs.length + '</span><button type="button" data-ver="1"' + (vk < vi.vs.length - 1 ? '' : ' disabled') + ' aria-label="다음 답"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>'); }
    if (busy) h.push('<div class="row him typing"><div class="pic">' + (info.group ? '' : '<div class="av" data-pid="' + esc(info.pid) + '"></div>') + '</div><div class="col">' + (info.group ? '' : '<div class="nm">' + esc(pname(info.pid)) + '</div>') + '<div class="b"><i></i><i></i><i></i></div></div></div>');
    if (!all.length && !busy) h.push('<div class="empty" style="margin:auto"></div>');
    h = h.filter(function (x, i) { return x.indexOf('<div class="day">') !== 0 || (i + 1 < h.length && h[i + 1].indexOf('<div class="day">') !== 0 && h[i + 1].indexOf('<div class="empty"') !== 0); });   // 보이는 게 없는 날짜 줄은 빼기
    log.innerHTML = h.join(''); fillUstk(log);
    if (sHits.length) paintHits();
    if (CALL) renderCall();
    if (capSel) paintCap();
    var seen = seenR[room];
    if (seen) log.querySelectorAll('.row[id]').forEach(function (rw) { if (!seen[rw.id]) rw.classList.add('new'); });
    seen = seenR[room] = {}; log.querySelectorAll('.row[id]').forEach(function (rw) { seen[rw.id] = 1; });
    log.querySelectorAll('.av[data-pid]').forEach(function (el) { avatarHTML(el, el.dataset.pid); });
    log.querySelectorAll('.photo[data-img]').forEach(function (el) {
      Core.imageURL(el.dataset.img).then(function (u) { if (u) { var i = new Image(); i.src = u; i.alt = ''; el.appendChild(i); } }).catch(function () {});
    });
    if (jump || near) { log.scrollTop = log.scrollHeight; stickT = Date.now(); }
  }
  // 처음 열 때 사진, 프사, 테마가 늦게 떠서 높이가 바뀌어도 맨 아래에 붙어 있게
  var stickT = 0;
  log.addEventListener('load', function () { if (edKeep()) return; if (Date.now() - stickT < 4000) log.scrollTop = log.scrollHeight; }, true);
  log.addEventListener('wheel', function () { stickT = 0; }, { passive: true });
  log.addEventListener('touchstart', function () { stickT = 0; }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(function () { if (edKeep()) return; if (Date.now() - stickT < 4000) log.scrollTop = log.scrollHeight; }).observe(log);
  log.addEventListener('scroll', function () {
    if (log.scrollTop < 40 && shown < store.chat.length) {
      var h = log.scrollHeight; shown += 200; renderChat(); log.scrollTop = log.scrollHeight - h;
    }
  });

  // ------------------------------------------------------------ 보내기
  var tIn = $('#tIn'), bSend = $('#bSend');
  tIn.addEventListener('input', function () { grow(tIn, 130); updSend(); });
  tIn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); $('#fChat').requestSubmit(); }
  });
  // 보내기 눌러도 키보드 안 내려가게 (입력칸에서 초점이 안 빠지게)
  bSend.addEventListener('mousedown', function (e) { e.preventDefault(); });
  // 전송 꾹: 크게 · 작게 보내기 (아이메시지처럼)
  var szNext = '', szHeld = false, szT = 0;
  function szClose() { var p = $('#szPop'); if (p) p.remove(); document.removeEventListener('pointerdown', szOut, true); }
  function szOut(e) { if (!e.target.closest('#szPop')) { szClose(); } }
  function szOpen() {
    if (!tIn.value.trim() || stkPick || roomInfo(room).face) return;
    szClose(); szHeld = true; haptic();
    var p = document.createElement('div'), r = bSend.getBoundingClientRect(), v = $('#vChat').getBoundingClientRect(), z = v.width / ($('#vChat').offsetWidth || 1) || 1;
    p.id = 'szPop'; p.innerHTML = '<button type="button" data-sz="big">크게</button><button type="button" data-sz="small">작게</button>';
    p.style.right = ((v.right - r.right) / z) + 'px'; p.style.bottom = ((v.bottom - r.top) / z + 10) + 'px';
    p.addEventListener('mousedown', function (e) { e.preventDefault(); });
    var pick = function (e) { var b = e.target.closest('[data-sz]'); if (!b) return; e.preventDefault(); szNext = b.dataset.sz; szClose(); haptic(); $('#fChat').requestSubmit(); szNext = ''; tIn.focus(); };
    p.addEventListener('touchend', pick, { passive: false }); p.addEventListener('click', pick);
    $('#vChat').appendChild(p); setTimeout(function () { document.addEventListener('pointerdown', szOut, true); }, 0);
  }
  bSend.addEventListener('pointerdown', function (e) { szHeld = false; clearTimeout(szT); if (!bSend.disabled && !(e.button > 0)) szT = setTimeout(szOpen, 400); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (k) { bSend.addEventListener(k, function () { clearTimeout(szT); }); });
  bSend.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  bSend.addEventListener('click', function (e) { if (szHeld) { szHeld = false; e.preventDefault(); } });
  bSend.addEventListener('touchend', function (e) {
    clearTimeout(szT); if (szHeld) { szHeld = false; e.preventDefault(); return; }
    if (bSend.disabled) return;
    e.preventDefault(); $('#fChat').requestSubmit(); tIn.focus();
  }, { passive: false });
  $('#fChat').addEventListener('submit', function (e) {
    e.preventDefault(); var v = tIn.value.trim(); if (!ready) return;
    if (!v && !stkPick) {
      if (roomInfo(room).face && !busyR[room]) {
        haptic(); var lm = store.chat[store.chat.length - 1], r0 = room;
        if (lm && lm.from === 'me' && !lm.sceneEnd && !lm.sceneStart && !lm.cont) { clearTimeout(timers[r0]); timers[r0] = null; fire(r0); }      // 현실방: 다 쳤으면 빈 칸 전송으로 답 받기
        else send({ cont: 'basic', contLabel: '계속' });      // 이미 답이 와 있으면 이어서 진행
      }
      return;
    }
    tIn.value = ''; grow(tIn, 130); updSend(); keepDraft();
    if (stkPick) { stkRecent(stkPick); var sk = { sticker: stkPick, text: '' }; if (replyTo && !v) { sk.reply = replyTo; setReply(null); } stkPrev(null); send(sk); if (!v) return; }
    if (roomInfo(room).face && !roomInfo(room).novel && /\*[^*\n]+\*/.test(v) && !ACT_RE.test(v.trim())) {      // 현실방: *행동* 이랑 말을 따로 (행동은 가운데 줄로)
      v.split(/(\*[^*\n]+\*)/).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (seg) { send({ text: seg }); });
      return;
    }
    var ex = { text: v }; if (szNext) ex.sz = szNext; if (replyTo) { ex.reply = replyTo; setReply(null); } send(ex);
  });
  // ---------------------------------------------------------------- 이모티콘
  var STK = [{"id": "d01", "name": "등돌림"}, {"id": "d02", "name": "백허그"}, {"id": "d03", "name": "광기 질주"}, {"id": "d04", "name": "출근완"}, {"id": "d05", "name": "퇴그니 ㅎㅎ"}, {"id": "d06", "name": "초롱초롱"}, {"id": "d07", "name": "선글라스 통화"}, {"id": "d08", "name": "엎드려 흐뭇"}, {"id": "d09", "name": "식은땀"}, {"id": "d10", "name": "들썩들썩"}, {"id": "d11", "name": "긁적"}, {"id": "d12", "name": "헤드폰"}, {"id": "d13", "name": "Hi"}, {"id": "d14", "name": "꼭 가야됩니까"}, {"id": "d15", "name": "근육 자랑"}, {"id": "d16", "name": "삿대질 싸움"}, {"id": "d17", "name": "뿌듯"}, {"id": "d18", "name": "물벼락"}, {"id": "d19", "name": "뿌아앙 오열"}, {"id": "d20", "name": "혼자 뚱뚱"}, {"id": "d21", "name": "손하트"}, {"id": "d22", "name": "신나는 춤"}, {"id": "d23", "name": "엄지척"}, {"id": "d24", "name": "째려봄"}, {"id": "d25", "name": "발악"}, {"id": "d26", "name": "엉엉"}, {"id": "d27", "name": "시무룩"}, {"id": "d28", "name": "눈물"}, {"id": "d29", "name": "어깨 으쓱"}, {"id": "d30", "name": "기둥 뒤 엿보기"}, {"id": "d31", "name": "졸림"}, {"id": "d32", "name": "훌쩍"}, {"id": "d33", "name": "토닥토닥"}, {"id": "d34", "name": "빡쳐서 돌진"}], stkPick = null;
  var USTK = [], USTKF = 'data/stickers.json';      // 내가 넣은 이모티콘 (암호화 저장)
  function stkAll() { return USTK.filter(function (x) { return !x.removed; }); }        // 기본 이모티콘은 없앰 (STK는 예전 대화에 남은 것 이름 · 그림용)
  function stkU(id) { for (var i = 0; i < USTK.length; i++) if (USTK[i].id === id) return USTK[i]; return null; }
  function stkName(id) { var u = stkU(id); if (u) return u.name || '이모티콘'; for (var i = 0; i < STK.length; i++) if (STK[i].id === id) return STK[i].name; return '이모티콘'; }
  function stkSrc(id) { return 'stickers/' + String(id).replace(/[^a-z0-9]/gi, '') + '.png?v=2'; }
  function stkImg(id, extra) { var u = stkU(id); return u ? '<img data-ustk="' + esc(u.img) + '" alt="' + esc(u.name || '') + '"' + (extra || '') + '>' : '<img src="' + stkSrc(id) + '" alt=""' + (extra || '') + '>'; }
  function fillUstk(root) { (root || document).querySelectorAll('img[data-ustk]:not([src])').forEach(function (im) { Core.imageURL(im.dataset.ustk).then(function (u) { if (u) im.src = u; }).catch(function () {}); }); }
  function loadUstk() { return Core.readJSON(USTKF, { items: [] }).then(function (x) { USTK = ((x.data || {}).items) || []; }).catch(function () {}); }
  function stkAddMenu() {
    var items = [{ label: '이모티콘 넣기', run: function () { stkAdd(false); } }, { label: '전부 지우고 새로 넣기', del: true, run: function () { stkAdd(true); } }];
    menu(items);
  }
  async function stkBase(off) {
    try { cfg = await Core.modifyJSON(CFG, {}, function (d) { if (off) d.stk_base_off = true; else delete d.stk_base_off; return d; }, '이모티콘'); } catch (e) { fail(e); return; }
    if ($('#stkPanel')) { stkPanel(false); stkPanel(true); }
  }
  async function stkFiles(list) {        // 그림 여러 장 · zip 풀어서 그림만
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (/\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') {
        if (!window.JSZip) await new Promise(function (ok, no) { var sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
        var z = await window.JSZip.loadAsync(f, { decodeFileName: function (b) { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { try { return new TextDecoder('euc-kr').decode(b); } catch (e2) { return String.fromCharCode.apply(null, b); } } } }), names = Object.keys(z.files).filter(function (n) { return !z.files[n].dir && /\.(png|jpe?g|gif|webp)$/i.test(n) && !/__MACOSX|(^|\/)\./.test(n); }).sort();
        for (var j = 0; j < names.length; j++) { var bl = await z.files[names[j]].async('blob'); out.push({ file: new File([bl], names[j].split('/').pop(), { type: /\.png$/i.test(names[j]) ? 'image/png' : /\.gif$/i.test(names[j]) ? 'image/gif' : /\.webp$/i.test(names[j]) ? 'image/webp' : 'image/jpeg' }), pack: names[j].indexOf('/') > 0 ? names[j].split('/')[0] : f.name.replace(/\.zip$/i, '') }); }
      } else if (/^image\//.test(f.type)) out.push({ file: f, pack: '' });
    }
    return out;
  }
  async function stkAdd(wipe) {        // 이모티콘 넣기: 그림(여러 장) · zip 고르면 올리고, Gemini가 이름 · 쓸 때를 붙임
    var fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*,.zip,application/zip'; fi.multiple = true;
    fi.onchange = async function () {
      var fs; try { fs = (await stkFiles([].slice.call(fi.files || []))).slice(0, 300); } catch (e) { fail(e); return; }
      if (!fs.length) { toast('그림을 못 찾았습니다'); return; }
      if (wipe && !(await ask('지금 있는 이모티콘을 전부 지우고 ' + fs.length + '개로 바꾸시겠습니까?', '', '바꾸기', true))) return;
      var add = [];
      for (var i = 0; i < fs.length; i++) {
        if (i % 10 === 0) toast('이모티콘을 올리는 중입니다 (' + i + '/' + fs.length + ')');
        try { var up = await Core.uploadImage(fs[i].file, 'stickers', { png: true, max: 360 }); add.push({ id: uid('u'), img: up.path, name: '', use: '', pack: fs[i].pack, at: stamp() }); } catch (e) { console.warn(e); }
      }
      if (!add.length) { toast('못 올렸습니다'); return; }
      try {
        var d = await Core.modifyJSON(USTKF, { items: [] }, function (x) { x.items = x.items || []; if (wipe) x.items.forEach(function (y) { y.removed = true; }); x.items = x.items.concat(add); return x; }, '이모티콘'); USTK = d.items || [];
      } catch (e) { fail(e); return; }
      stkPanel(false); stkPanel(true); toast(add.length + '개 넣었습니다. 이름을 붙이는 중입니다');
      var run = function (n) {
        Core.runAI('stickers', { room: 'main' }).then(function (r) { return loadUstk().then(function () { return r; }); }).then(function (r) {
          if ($('#stkPanel')) { stkPanel(false); stkPanel(true); }
          var left = USTK.filter(function (x) { return !x.removed && !x.name; }).length;
          if (r === 'success' && left && n < 6) run(n + 1); else if (left) toast('이름 못 붙인 게 ' + left + '개 있습니다');
        }).catch(function () {});
      };
      run(0);
    };
    fi.click();
  }
  function stkEdit(id) { stkMgr(id); }
  function stkKw(u) { return String(u.use || '').split(/\s*[,·、]\s*/).map(function (t) { return t.trim(); }).filter(Boolean); }
  function stkMgr(sel) {        // 이모티콘 관리: 묶음별로 보고, 골라서 이름 · 키워드 · 묶음 고치기
    var box = midFull('이모티콘'); box.parentNode.classList.add('stkmgr');
    var mine = function () { return USTK.filter(function (x) { return !x.removed; }); };
    var cur = sel && stkU(sel) ? (stkU(sel).pack || '') : (stkTab != null ? stkTab : '');
    var draw = function () {
      var all = mine(), packs = []; all.forEach(function (x) { var p = x.pack || ''; if (packs.indexOf(p) < 0) packs.push(p); });
      packs.sort(function (a, b) { return !a ? 1 : !b ? -1 : a.localeCompare(b, 'ko', { numeric: true }); });
      var gone = USTK.filter(function (x) { return x.removed; }), TR = '\u0001trash';
      if (cur === TR ? !gone.length : packs.indexOf(cur) < 0) cur = packs[0] || '';
      var inP = cur === TR ? gone.slice().reverse() : all.filter(function (x) { return (x.pack || '') === cur; });
      if (cur === TR) sel = null;
      if (sel && !inP.some(function (x) { return x.id === sel; })) sel = null;
      var u = sel && stkU(sel);
      box.innerHTML = '<div class="smp">' + packs.map(function (p) { var n = all.filter(function (x) { return (x.pack || '') === p; }).length; return '<button type="button" data-smp="' + esc(p) + '"' + (p === cur ? ' class="on"' : '') + '>' + esc(p || '기본') + ' <i>' + n + '</i></button>'; }).join('')
        + (gone.length ? '<button type="button" data-smp="' + TR + '"' + (cur === TR ? ' class="on"' : '') + '>지운 것 <i>' + gone.length + '</i></button>' : '')
        + (packs.length && cur !== TR ? '<button type="button" class="smren" aria-label="묶음 이름 바꾸기"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>' : '') + '</div>'
        + '<div class="smg">' + inP.map(function (x) { return '<button type="button" ' + (cur === TR ? 'data-smback' : 'data-smi') + '="' + esc(x.id) + '"' + (x.id === sel ? ' class="on"' : '') + '>' + stkImg(x.id, ' loading="lazy"') + '</button>'; }).join('')
        + (cur === TR ? '' : '<button type="button" class="smadd" aria-label="이모티콘 넣기"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>') + '</div>'
        + (u ? '<div class="sme"><div class="smet">' + stkImg(u.id) + '<div><input class="smn" maxlength="20" placeholder="이름"><div class="smkw">' + stkKw(u).map(function (k, i) { return '<span>' + esc(k) + '<button type="button" data-smkx="' + i + '" aria-label="빼기">×</button></span>'; }).join('') + '<input class="smki" placeholder="키워드 추가" maxlength="12"></div></div></div>'
          + '<div class="smrow"><span>묶음</span><div class="smpk">' + packs.map(function (p) { return '<button type="button" data-smto="' + esc(p) + '"' + (p === (u.pack || '') ? ' class="on"' : '') + '>' + esc(p || '기본') + '</button>'; }).join('') + '<input class="smnew" placeholder="새 묶음" maxlength="16"></div></div>'
          + '<div class="acts"><button type="button" class="btn smai">AI로 다시</button></div><button type="button" class="smdel">이모티콘 지우기</button></div>' : '<p class="smhint">' + (inP.length ? '' : '이모티콘이 없습니다') + '</p>');
      fillUstk(box);
      if (u) { var ni = $('.smn', box); ni.value = u.name || ''; ni.onchange = function () { save(u.id, { name: ni.value.trim().slice(0, 20), auto: false }); }; }
    };
    var save = function (id, patch, redraw) { return stkSave(id, patch).then(function () { if (redraw !== false) draw(); if ($('#stkPanel')) { stkPanel(false); stkPanel(true); } }); };
    box.onclick = function (e) {
      var t;
      if ((t = e.target.closest('[data-smp]'))) { cur = t.dataset.smp; sel = null; draw(); return; }
      if ((t = e.target.closest('[data-smback]'))) { save(t.dataset.smback, { removed: false }).then(function () { toast('되살렸습니다'); }); return; }
      if ((t = e.target.closest('[data-smi]'))) { sel = sel === t.dataset.smi ? null : t.dataset.smi; draw(); return; }
      if (e.target.closest('.smadd')) { closeLayer(); stkAddMenu(); return; }
      if (e.target.closest('.smren')) {
        var old = cur; editLine('묶음 이름', old).then(function (v) { if (v == null) { stkMgr(sel); return; } v = v.trim().slice(0, 16);
          Core.modifyJSON(USTKF, { items: [] }, function (x) { (x.items || []).forEach(function (y) { if ((y.pack || '') === old) { if (v) y.pack = v; else delete y.pack; } }); return x; }, '이모티콘 묶음')
            .then(function (d) { USTK = d.items || []; stkTab = v; cur = v; stkMgr(sel); if ($('#stkPanel')) { stkPanel(false); stkPanel(true); } }).catch(fail); });
        return;
      }
      var u = sel && stkU(sel); if (!u) return;
      if ((t = e.target.closest('[data-smkx]'))) { var kw = stkKw(u); kw.splice(+t.dataset.smkx, 1); save(u.id, { use: kw.join(', '), auto: false }); return; }
      if ((t = e.target.closest('[data-smto]'))) { var to = t.dataset.smto; var pt = to ? { pack: to } : { pack: '' }; cur = to; save(u.id, pt); return; }
      if (e.target.closest('.smai')) { save(u.id, { name: '', use: '' }, false).then(function () { toast('이름을 붙이는 중입니다'); Core.runAI('stickers', { room: 'main' }).then(loadUstk).then(function () { if (!layer.hidden && $('.stkmgr', document)) draw(); }); }); return; }
      if ((t = e.target.closest('.smdel'))) {        // 두 번 눌러야 지워짐 (잘못 누르기 쉬워서)
        if (!t.classList.contains('sure')) { t.classList.add('sure'); t.textContent = '한 번 더 누르면 지웁니다'; setTimeout(function () { if (t.isConnected) { t.classList.remove('sure'); t.textContent = '이모티콘 지우기'; } }, 3000); return; }
        var id = u.id; sel = null; save(id, { removed: true }).then(function () { toast('지웠습니다. 지운 것에서 되살릴 수 있습니다'); }); return; }
    };
    box.onkeydown = function (e) {
      if (e.key !== 'Enter' || e.isComposing) return; var u = sel && stkU(sel); if (!u) return;
      if (e.target.classList.contains('smki')) { e.preventDefault(); var v = e.target.value.trim(); if (!v) return; var kw = stkKw(u); if (kw.indexOf(v) < 0) kw.push(v); save(u.id, { use: kw.join(', ').slice(0, 120), auto: false }); }
      else if (e.target.classList.contains('smnew')) { e.preventDefault(); var p = e.target.value.trim().slice(0, 16); if (!p) return; cur = p; save(u.id, { pack: p }); }
      else if (e.target.classList.contains('smn')) { e.preventDefault(); e.target.blur(); }
    };
    draw();
  }
  function stkEditOld(id) {
    var u = stkU(id); if (!u) return;
    menu([
      { label: '이름 고치기', run: function () { setTimeout(function () { editLine('이모티콘 이름', u.name || '').then(function (v) { if (v == null) return; v = v.trim(); stkSave(id, { name: v.slice(0, 20), auto: false }); }); }, 60); } },
      { label: '쓸 때 고치기', run: function () { setTimeout(function () { editLine('쓸 때', u.use || '').then(function (v) { if (v == null) return; stkSave(id, { use: v.trim().slice(0, 60), auto: false }); }); }, 60); } },
      { label: '다시 분류', run: function () { stkSave(id, { name: '', use: '' }).then(function () { toast('이름을 붙이는 중입니다'); Core.runAI('stickers', { room: 'main' }).then(loadUstk).then(function () { if ($('#stkPanel')) { stkPanel(false); stkPanel(true); } }); }); } },
      { label: '지우기', del: true, run: function () { stkSave(id, { removed: true }).then(function () { if ($('#stkPanel')) { stkPanel(false); stkPanel(true); } }); } }
    ]);
  }
  async function stkSave(id, patch) {
    try { var d = await Core.modifyJSON(USTKF, { items: [] }, function (x) { (x.items || []).forEach(function (y) { if (y.id === id) Object.assign(y, patch); }); return x; }, '이모티콘'); USTK = d.items || []; } catch (e) { fail(e); }
  }
  function stkPrev(id) {
    stkPick = id; var pv = $('#stkPrev');
    if (!id) { if (pv) pv.remove(); updSend(); return; }
    if (!pv) { pv = document.createElement('div'); pv.id = 'stkPrev'; pv.className = 'stkprev'; $('#fChat').before(pv); }
    pv.innerHTML = '<button type="button" class="spimg" aria-label="보내기">' + stkImg(id) + '</button><button type="button" class="spx" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';
    fillUstk(pv);
    var vc = $('#vChat'), fc = $('#fChat'), place = function () { if (!pv.isConnected) return; var r1 = vc.getBoundingClientRect(), r2 = fc.getBoundingClientRect(), z = r1.width / (vc.offsetWidth || 1) || 1; pv.style.bottom = ((r1.bottom - r2.top) / z) + 'px'; };
    place(); requestAnimationFrame(place); stkPrev.place = place;
    pv.querySelector('.spx').onclick = function () { stkPrev(null); };
    pv.querySelector('.spimg').onclick = function () { $('#fChat').requestSubmit(); };
    bSend.disabled = false;
  }
  (function () {        // 키보드 · 이모티콘 창이 열리고 닫혀 입력창이 움직이면 미리보기도 입력창 바로 위로 따라가기
    var re = function () { if (stkPick && stkPrev.place) { stkPrev.place(); [80, 200, 400].forEach(function (t) { setTimeout(function () { if (stkPick && stkPrev.place) stkPrev.place(); }, t); }); } };
    addEventListener('resize', re); if (window.visualViewport) { visualViewport.addEventListener('resize', re); visualViewport.addEventListener('scroll', re); }
    tIn.addEventListener('focus', re); tIn.addEventListener('blur', re);
    if (window.ResizeObserver) new ResizeObserver(re).observe($('#vChat'));
    stkPrev.re = re;
  })();
  // 이모티콘 창 열린 채로 대화 부분 누르면 내리기
  log.addEventListener('click', function (e) {        // 장면 끝 줄 누르면 다음 장면 지침 고치기
    var sn = e.target.closest('[data-scnote]'); if (!sn) return;
    var id = sn.dataset.scnote, m0 = store.chat.filter(function (x) { return x.id === id; })[0]; if (!m0) return;
    var r = room; editBox(m0.sceneStart ? '이번 장면 지침' : '다음 장면 지침', m0.note || '', true).then(function (v) { if (v == null) return; v = v.trim().slice(0, 500);
      Core.modifyJSON(RP(r), EMPTY(), function (d) { norm(d); d.chat.forEach(function (x) { if (x.id === id) { if (v) x.note = v; else delete x.note; } }); return d; }, '장면 지침').then(function () { if (room === r) reloadChat(); }).catch(fail); });
  });
  log.addEventListener('pointerdown', function () { if (!capSel && ($('#stkPanel') || stkPick)) { stkPanel(false); if (stkPick) stkPrev(null); } });
  var stkTab = null; try { stkTab = localStorage.getItem('stk_tab'); } catch (e) {}        // 마지막에 고른 묶음 기억
  function stkRecentList() { try { return JSON.parse(localStorage.getItem('stk_recent') || '[]'); } catch (e) { return []; } }
  function stkRecent(id) { try { var a = stkRecentList().filter(function (x) { return x !== id; }); a.unshift(id); localStorage.setItem('stk_recent', JSON.stringify(a.slice(0, 30))); } catch (e) {} }
  function stkPanel(open) {
    var pn = $('#stkPanel'), on = open === undefined ? !pn : open;
    $('#bStk').classList.toggle('on', on);
    if (!on) { if (pn) pn.remove(); if (stkPrev.re) stkPrev.re(); return; }
    if (pn) return; setTimeout(function () { if (stkPrev.re) stkPrev.re(); }, 0);
    pn = document.createElement('div'); pn.id = 'stkPanel'; pn.className = 'stkpanel';
    var all = stkAll(), packs = []; all.forEach(function (x) { var p = x.pack || ''; if (packs.indexOf(p) < 0) packs.push(p); });
    packs.sort(function (a, b) { return !a ? 1 : !b ? -1 : a.localeCompare(b, 'ko', { numeric: true }); });
    var rec = stkRecentList().filter(function (id) { return all.some(function (x) { return x.id === id; }); });
    var tabs = (rec.length ? ['\u0001recent'] : []).concat(['\u0001all'], packs);
    if (stkTab == null || tabs.indexOf(stkTab) < 0) stkTab = rec.length ? '\u0001recent' : (packs[0] != null ? packs[0] : '\u0001all');
    var inTab = function (t) { return t === '\u0001recent' ? rec.map(function (id) { return all.filter(function (x) { return x.id === id; })[0]; }) : t === '\u0001all' ? all : all.filter(function (x) { return (x.pack || '') === t; }); };
    var grid = function () { return inTab(stkTab).map(function (x) { return '<button type="button" data-stk="' + x.id + '" aria-label="' + esc(x.name || '') + '">' + stkImg(x.id, ' loading="lazy"') + '</button>'; }).join(''); };
    var tabBtn = function (t) {
      var inner = t === '\u0001recent' ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>' : t === '\u0001all' ? '<b>ALL</b>' : stkImg((inTab(t)[0] || {}).id || '', '');
      return '<button type="button" data-stkt="' + esc(t) + '"' + (t === stkTab ? ' class="on"' : '') + ' title="' + esc(t === '\u0001recent' ? '최근' : t === '\u0001all' ? '전체' : (t || '기본')) + '">' + inner + '</button>';
    };
    pn.innerHTML = '<div class="stktabs">' + tabs.map(tabBtn).join('') + '<button type="button" class="stkadd" title="이모티콘 관리" aria-label="이모티콘 관리"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button></div><div class="stkgrid">' + grid() + '</div>';
    pn.addEventListener('click', function (e) { var t = e.target.closest('[data-stkt]'); if (!t) return; e.stopPropagation(); stkTab = t.dataset.stkt; try { localStorage.setItem('stk_tab', stkTab); } catch (e2) {} pn.querySelectorAll('[data-stkt]').forEach(function (x) { x.classList.toggle('on', x === t); }); $('.stkgrid', pn).innerHTML = grid(); fillUstk(pn); }, true);
    $('#fChat').after(pn); tIn.blur(); fillUstk(pn);
    pn.addEventListener('contextmenu', function (e) { var b = e.target.closest('[data-stk]'); if (b && stkU(b.dataset.stk)) { e.preventDefault(); stkEdit(b.dataset.stk); } });
    var hold = null; pn.addEventListener('pointerdown', function (e) { var b = e.target.closest('[data-stk]'); if (!b || !stkU(b.dataset.stk)) return; hold = setTimeout(function () { hold = 'done'; haptic(); stkEdit(b.dataset.stk); }, 550); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { pn.addEventListener(ev, function () { if (hold && hold !== 'done') clearTimeout(hold); }); });
    pn.addEventListener('click', function (e) { if (hold === 'done') { hold = null; return; } if (e.target.closest('.stkadd')) { stkMgr(); return; } var b = e.target.closest('[data-stk]'); if (!b) return; haptic(); if (stkPick === b.dataset.stk) { $('#fChat').requestSubmit(); return; } stkPrev(b.dataset.stk); });
    if (log.scrollHeight - log.scrollTop - log.clientHeight < 80) setTimeout(function () { log.scrollTop = log.scrollHeight; }, 30);
  }
  $('#bStk').addEventListener('click', function () { stkPanel(); });
  // 현실방: 따옴표 쌍 넣기 (고른 글자가 있으면 감싸기)
  // 현실방: 따옴표 쌍 / * 쌍 넣기 (고른 글자가 있으면 감싸기). 눌러도 키보드 안 내려가게 포커스 안 뺏음
  function wrapIns(ch) {
    var a = tIn.selectionStart, b = tIn.selectionEnd, v = tIn.value, mid = v.slice(a, b);
    tIn.value = v.slice(0, a) + ch + mid + ch + v.slice(b);          // 버튼은 하나지만 실제로는 쌍으로
    var c = mid ? b + 2 : a + 1; tIn.focus(); tIn.setSelectionRange(c, c);
    grow(tIn, 130); updSend();
  }
  if ($('#bAst') && !$('#bAst svg')) $('#bAst').innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 6v12M6.8 9l10.4 6M6.8 15l10.4-6"/></svg>';      // 글자 * 은 폰마다 높이가 달라서 그림으로
  [['#bQt', '"'], ['#bAst', '*']].forEach(function (p) {
    var el = $(p[0]);
    el.addEventListener('mousedown', function (e) { e.preventDefault(); });
    el.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
    el.addEventListener('touchend', function (e) { e.preventDefault(); wrapIns(p[1]); }, { passive: false });
    el.addEventListener('click', function () { wrapIns(p[1]); });
  });
  tIn.addEventListener('focus', function () { stkPanel(false); });
  function localAdd(r, m) {       // 지금 안 보고 있는 방에 기록 하나 남기기
    var st = stores[r]; if (st && st.chat) st.chat.push(m);
    Core.modifyJSON(RP(r), EMPTY(), function (d) { norm(d); if (!d.chat.some(function (x) { return x.id === m.id; })) d.chat.push(m); }, '통화').catch(fail);
    if (room === r) renderChat(); renderRooms();
  }
  function send(extra) {
    if (lockedRoom(room)) { lockSay(room); return; }
    var r = room, st = store;
    var m = Object.assign({ id: uid('m'), from: 'me', text: '', at: stamp(), dev: DEV }, extra);
    st.chat.push(m); (localR[r] = localR[r] || {})[m.id] = m; renderChat(true);
    var job = Core.modifyJSON(RP(r), EMPTY(), function (d) { norm(d); if (!d.chat.some(function (x) { return x.id === m.id; })) d.chat.push(m); }, '메시지')
      .then(function (d) { delete localR[r][m.id]; return d; }, function (e) {
        delete localR[r][m.id];
        stores[r].chat = stores[r].chat.filter(function (x) { return x.id !== m.id; }); if (room === r) { store = stores[r]; renderChat(); }
        if (m.text && !tIn.value && room === r) { tIn.value = m.text; grow(tIn, 130); bSend.disabled = false; }
        fail(e); throw e;
      });
    (savesR[r] = savesR[r] || []).push(job);
    if (m.callEnd) return;
    if (m.sceneStart) { job.then(function () { toast('새 장면을 시작했습니다'); }, function () {}); return; }
    if (m.sceneEnd) { job.then(function () { Core.runAI('memory', { room: r }).catch(function () {}); }, function () {}); return; }      // 장면 끝: 기억에 접어 넣기
    if (!vis(m.text) && !m.img && !m.sticker && !m.skip && !m.cont && !m.money && !m.omok && !m.ark && !m.callStart) { job.then(function () { toast('다음 답부터 반영됩니다'); }, function () {}); return; }
    if (m.call) { callHold(r); if (CALL) renderCall(); return; }   // 통화 중: 말 끝날 때까지 조금 기다렸다가
    if (roomInfo(r).self) return;        // 나와의 채팅: 메모용, 답 없음
    if (m.ark) { clearTimeout(timers[r]); timers[r] = null; fire(r, true); return; }
    if (roomInfo(r).face && !m.cont && !m.skip) return;        // 현실방: 자동으로 답 안 함 (빈 칸 전송 누르면 답)
    clearTimeout(timers[r]); timers[r] = setTimeout(function () { timers[r] = null; fire(r); }, 5000);
  }
  // 아직 치는 중이면 답장 부르는 걸 미룸 (한 마디만 읽고 답하는 것 방지)
  tIn.addEventListener('input', function () {
    var r = room; if (CALL || !timers[r] || !tIn.value) return;
    clearTimeout(timers[r]); timers[r] = setTimeout(function () { timers[r] = null; fire(r); }, 5000);
  });
  function replyDelay() {
    var d = cfg.reply_delay;
    if (d === 'some') return 15000 + Math.random() * 75000;
    if (d === 'random') { var x = Math.random(); return x < 0.35 ? Math.random() * 20000 : x < 0.8 ? 30000 + Math.random() * 120000 : 150000 + Math.random() * 120000; }
    return 0;
  }
  function pendingIn(r) {
    var st = stores[r]; if (!st || !st.chat) return false;
    var up = st.answered_upto || '';
    return st.chat.some(function (m) { return m.from === 'me' && m.at > up && (vis(m.text) || m.img || m.sticker || m.skip || m.cont || m.regen || m.money || m.omok || m.ark || m.callStart); });
  }
  function catchUp(r) {   // 앱을 닫아둔 사이 답 못 받은 방
    if (busyR[r] || timers[r] || !pendingIn(r)) return;
    timers[r] = setTimeout(function () { timers[r] = null; fire(r, true); }, 1500);
  }
  async function fire(r, noWait) {
    r = r || room; if (roomInfo(r).self) return;
    if (busyR[r]) {
      againR[r] = true;
      // 앞 답장이 '읽고 뜸 들이는' 중인데 전화를 걸었으면: 그게 끝나길(몇 분) 기다리지 않고 통화용으로 바로 하나 더 돌림
      if (CALL && CALL.room === r && waitR[r] && !nowR[r]) {
        nowR[r] = true;
        Promise.all(savesR[r] || []).catch(function () {}).then(function () { return Core.runAI('chat', { room: r, wait: '0', seen: 'true' }); }).catch(function () {}).then(function () { nowR[r] = false; peek(r, true); });
      }
      return;
    }
    busyR[r] = true; if (room === r) renderChat(true);
    var ok = true;
    try { await Promise.all(savesR[r] || []); } catch (e) { ok = false; }
    savesR[r] = [];
    if (ok) {
      var old = (stores[r] || {}).updated_at, res;
      var lastMe = ((stores[r] || {}).chat || []).filter(function (m) { return m.from === 'me'; }).pop(), hung = !!(lastMe && lastMe.callEnd);        // 전화 끊은 기록은 답할 게 없으니 뜸 들이지 않음 (몇 분씩 붙잡고 있으면 그동안 다시 건 전화가 안 받아짐)
      var wait = (noWait || hung || roomInfo(r).face || (CALL && CALL.room === r)) ? 0 : Math.round(replyDelay() / 1000); waitR[r] = wait > 0;      // 현실방은 바로 쓰기 시작
      if (wait > 0 && room === r) renderChat();
      var wt = wait > 0 ? setTimeout(function () { if (busyR[r] && waitR[r]) { waitR[r] = false; if (room === r) renderChat(); } }, wait * 1000 + 15000) : 0;   // 기다리는 시간 지나면 쓰는 중 보이기
      var pk = setInterval(function () { if (!waitR[r] || Date.now() - t0 > wait * 1000 || (CALL && CALL.room === r)) peek(r, true); }, 7000), t0 = Date.now();        // 통화 중엔 뜸 들이는 중이어도 계속 확인
      try { res = await Core.runAI('chat', { room: r, wait: String(wait), seen: document.visibilityState === 'visible' ? 'true' : '' }); } catch (e) { res = 'failure'; fail(e); }      // 보고 있을 때 보낸 답은 폰 알림 대신 앱 안 띠로
      clearInterval(pk); clearTimeout(wt);
      waitR[r] = false;
      if (res === 'success') {
        try { var bef = ((stores[r] || {}).chat || []).length; setStore(r, await Core.reloadUntilChanged(RP(r), EMPTY(), old)); failed = {};
          var nw = ((stores[r] || {}).chat || []).slice(bef).filter(function (m) { return m.from === 'ai' && !m.hid; });
          if (nw.length) { var lm0 = nw[nw.length - 1]; inBanner({ title: roomInfo(r).name || '체리톡', body: lm0.ark ? arkLabel(lm0.ark, r) : lm0.sticker ? '이모티콘' : lm0.photo || lm0.img ? '사진' : String(lm0.text || '').replace(/\*[^*]*\*/g, '').trim() || '…', room: r }); }
        } catch (e) { fail(e); }
        Core.readJSON(CFG, {}).then(function (x) { if (x && x.data && Object.keys(x.data).length) { cfg = x.data; if (curTab === 'vFriends') renderFriends(); } }).catch(function () {});   // 캐릭터가 상메를 바꿨을 수도
      } else if (res === 'cancelled') { peek(r, true);        // 뒤에 보낸 말이 대신 줄 선 것: 실패가 아님
      } else {
        toast('답장을 못 받았습니다. GitHub → Actions → ai 기록을 확인해 주세요');
        var lm = (stores[r].chat || []).filter(function (x) { return x.from === 'me'; }).pop(); if (lm) failed[lm.id] = 1;
      }
    }
    busyR[r] = false; if (room === r) renderChat(true); if (curTab === 'vRooms') renderRooms();
    if (againR[r]) { againR[r] = false; fire(r); }
  }
  // 답장 도착을 Actions 끝나길 기다리지 않고 바로 확인 (알림 왔는데 입력 중으로 남는 문제)
  var peeking = {}, nowR = {};
  // 알림에 실려 온 답장을 저장소 다시 읽기 전에 바로 넣기
  function mergePush(d) {
    var r = d && d.room, st = r && stores[r]; if (!st || !d.items) { if (r) peek(r, true); return false; }
    var have = {}; st.chat.forEach(function (x) { have[x.id] = 1; });
    var add = d.items.filter(function (x) { return x && x.id && !have[x.id]; });
    if (!add.length) return false;
    st.chat = st.chat.concat(add).sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    if (d.upto && d.upto > (st.answered_upto || '')) st.answered_upto = d.upto;
    if (d.react && d.react.id) st.chat.forEach(function (x) { if (x.id === d.react.id) { x.react = d.react.emoji; x.fav = true; } });
    (d.got || []).forEach(function (id) { st.chat.forEach(function (x) { if (x.id === id && x.money) x.money.got = true; }); });
    waitR[r] = false;
    if (room === r) { store = st; renderChat(true); }
    renderRooms(); setTimeout(checkRing, 0);
    setTimeout(function () { peek(r, true); }, 15000);      // 나중에 저장소 것으로 맞추기
    return true;
  }
  async function drainPush() {
    try {
      if (!window.caches) return; var c = await caches.open('cherry-push'), ks = await c.keys();
      for (var i = 0; i < ks.length; i++) { try { var res = await c.match(ks[i]); mergePush(await res.json()); } catch (e) {} await c.delete(ks[i]); }
    } catch (e) {}
  }
  function newAI(d, st) {        // 저장소 쪽에 내가 아직 못 본 AI 말풍선이 있나
    var have = {}; ((st && st.chat) || []).forEach(function (x) { have[x.id] = 1; });
    return ((d && d.chat) || []).some(function (x) { return x.from === 'ai' && !have[x.id]; });
  }
  async function peek(r, force) {
    if (peeking[r] || (!force && !pendingIn(r))) return; peeking[r] = true;
    try {
      var d = (await Core.readJSON(RP(r), EMPTY())).data, st = stores[r] || {};
      if (d && ((d.answered_upto || '') > (st.answered_upto || '') || newAI(d, st))) { setStore(r, d); waitR[r] = false; if (room === r) renderChat(true); if (curTab === 'vRooms') renderRooms(); }
    } catch (e) {} finally { peeking[r] = false; }
  }
  // ---------------------------------------------------------------- PC 프로그램: 직접 새 메시지 확인해서 알림
  if (window.cherryDesktop && !SOLO) {
    var dskBusy = false;
    setInterval(async function () {
      if (!ready || dskBusy) return; dskBusy = true;
      try {
        var mu = cfg.room_mute || {};
        for (var x of roomList()) {
          var r = x.id, old = stores[r];
          if (!old && r !== 'main' && !(readAt[r] !== undefined)) continue;      // 한 번도 안 연 방은 건너뜀
          var d; try { d = (await Core.readJSON(RP(r), EMPTY())).data; } catch (e) { continue; }
          if (!d || !old) { if (d) setStore(r, d); continue; }
          var have = {}; (old.chat || []).forEach(function (m) { have[m.id] = 1; });
          var fresh = (d.chat || []).filter(function (m) { return m.from === 'ai' && !have[m.id] && !(m.call && !m.ring); });
          if (!fresh.length && (d.answered_upto || '') <= (old.answered_upto || '')) continue;
          setStore(r, d); waitR[r] = false;
          if (room === r) renderChat(true); renderRooms(); badges();
          var looking = document.hasFocus() && room === r && curTab === 'vChat';
          if (looking || mu[r]) continue;
          fresh = fresh.filter(function (m) {
            if (m.first) return true;
            var lastMe = null; (d.chat || []).forEach(function (q) { if (q.from === 'me' && q.at <= m.at) lastMe = q; });
            return !(lastMe && lastMe.dev && lastMe.dev !== DEV);      // 다른 브라우저에서 대화 중이면 여기선 조용히
          });
          fresh.slice(0, 4).forEach(function (m) {
            var body = m.ark ? arkLabel(m.ark, r) : m.ring ? '음성통화' : vis(m.text).replace(SHARE_RE, function (a, k) { return k === '음성메시지' ? k : a; }) || (m.img ? '사진' : m.omok ? '오목' : m.money ? '송금' : m.sticker ? '이모티콘' : '');
            if (!body) return;
            try {
              var n = new Notification(x.group ? (pname(m.who || '') + ' · ' + x.name) : x.name, { body: body, icon: 'icon-180.png', tag: 'm-' + m.id, silent: false });
              n.onclick = function () { window.cherryDesktop.focus(); if (pcNarrow()) { markRead(r); popRoom(r); } else openRoom(r); };
            } catch (e) {}
          });
        }
      } finally { dskBusy = false; }
    }, 40000);
  }
  // 답장: 말풍선을 왼쪽으로 밀면 그 말에 답장
  var replyTo = null;
  tIn.addEventListener('keydown', function (e) {        // 빈 입력창에서 지우기: 답장 → 이모티콘 미리보기 순서로 없애기
    if (e.key !== 'Backspace' || tIn.value || e.isComposing) return;
    if (replyTo) { setReply(null); e.preventDefault(); } else if (stkPick) { stkPrev(null); e.preventDefault(); }
  });
  function setReply(m) {
    var old = $('#fChat .rq'); if (old) old.remove();
    if (!m) { replyTo = null; return; }
    var who = m.from === 'me' ? pname(roomMe(room)) : pname(roomInfo(room).group ? (m.who || 'main') : (roomInfo(room).pid || 'main'));
    var txt = vis(m.text) || (m.img ? '사진' : m.omok ? '오목' : m.money ? '송금 ' + won(m.money.amt) : m.sticker ? '이모티콘' : '');
    replyTo = { id: m.id, who: who, text: txt.slice(0, 80) };
    var q = document.createElement('div'); q.className = 'rq';
    q.innerHTML = '<div><b></b><span></span></div><button type="button" class="ic" aria-label="답장 취소"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
    q.querySelector('b').textContent = who + '에게 답장'; q.querySelector('span').textContent = replyTo.text;
    q.querySelector('button').onclick = function () { setReply(null); };
    $('#fChat').insertBefore(q, $('#fChat').firstChild); tIn.focus();
  }
  (function () {
    var sx = 0, sy = 0, dx = 0, on = false, lock = '', row = null, rdy = false;
    log.addEventListener('touchstart', function (e) {
      rdy = false; buzzed = false;
      if (capSel || e.touches.length !== 1) return;
      var r = e.target.closest('.row[id]'); if (!r || r.classList.contains('typing') || r.classList.contains('nvrow')) return;      // 현실방 글은 밀어서 답장 없음
      var t = e.touches[0]; if (t.clientX < 36 || t.clientX > innerWidth - 30) return;      // 왼쪽 끝은 뒤로가기, 오른쪽 끝은 메뉴
      row = r; sx = t.clientX; sy = t.clientY; dx = 0; on = true; lock = '';
    }, { passive: true });
    log.addEventListener('touchmove', function (e) {
      if (!on) return;
      var t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
      if (!lock) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; lock = (Math.abs(mx) > Math.abs(my) * 1.3 && mx < 0) ? 'x' : 'y'; if (lock === 'x') { clearTimeout(pressT); pressT = null; log.querySelectorAll('.pressing').forEach(function (x) { x.classList.remove('pressing'); }); } }
      if (lock !== 'x') { on = false; return; }
      e.preventDefault();
      dx = Math.max(-90, Math.min(0, mx)); if (dx < -60) dx = -60 + (dx + 60) * 0.3;
      row.style.transition = 'none'; row.style.transform = 'translateX(' + dx + 'px)';
      row.classList.toggle('rready', dx < -48); var was = rdy; rdy = dx < -48;
      if (rdy && !was && !buzzed) { buzzed = true; hapReply(); }        // 답장 선을 넘는 순간 울림: 손 뗄 때는 아이폰이 진동을 안 내줌
    }, { passive: false });
    function end() {
      if (!on) return; on = false; if (lock !== 'x' || !row) return;
      var go = dx < -48, r = row;
      r.style.transition = 'transform .3s cubic-bezier(.2,1.3,.4,1)'; r.style.transform = ''; r.classList.remove('rready');
      if (go) { if (!buzzed) hapReply(); var m = find(r.id.slice(2)); if (m) setReply(m); }        // 여기서 울려도 buzzed는 안 세움: 아이폰이 손 뗌(pointerup)을 이보다 늦게 주면 거기서 한 번 더 시도
      setTimeout(function () { rdy = false; }, 400);
    }
    var buzzed = false;
    function hapReply() { var ae0 = document.activeElement; haptic(true); if (ae0 && ae0.focus && ae0 !== document.activeElement) ae0.focus({ preventScroll: true }); }
    // 아이폰은 pointerup 안에서 울려야 진동이 나는 경우가 있어 먼저 시도
    var hapUp = function (e) { if (e.pointerType === 'touch' && rdy && !buzzed) { buzzed = true; hapReply(); } };
    log.addEventListener('pointerup', hapUp); document.addEventListener('pointerup', hapUp, true);        // 터치 끝 순서와 상관없이 (밀기 끝나면 rdy 유지)
    log.addEventListener('touchend', end); log.addEventListener('touchcancel', end);
  })();
  var lastTap = { id: '', t: 0 }, nvTap = { id: '', t: 0 };
  log.addEventListener('click', function (e) {
    if (!PC && !capSel) { var nb = e.target.closest('.nvb[data-id]'); if (nb) {      // 현실방 글: 두 번 톡 하면 메뉴 (한 번은 아무것도 안 함, 꾹은 글자 선택)
      var sel = window.getSelection && String(getSelection()), now = Date.now();
      if (!sel && nvTap.id === nb.dataset.id && now - nvTap.t < 350) { nvTap = { id: '', t: 0 }; msgMenu(nb.dataset.id, nb); } else nvTap = { id: nb.dataset.id, t: now };
      return; } }
    var vmb = !capSel && e.target.closest('[data-vm]'); if (vmb) { haptic(); vmTap(vmb.dataset.vm, vmb); return; }
    var tb = e.target.closest('.b[data-id],.pcard[data-id]');
    if (tb && !tb.closest('.typing')) {         // 두 번 톡톡 → 하트
      var now2 = Date.now(), tid = tb.dataset.id;
      if (lastTap.id === tid && now2 - lastTap.t < 330) {
        lastTap = { id: '', t: 0 };
        var mm = find(tid);
        if (mm) { haptic(); setReact(tid, (mm.react || (mm.fav ? '❤️' : '')) === '❤️' ? '' : '❤️'); var nb = document.querySelector('[data-id="' + tid + '"] .fav'); if (nb) nb.classList.add('popin'); }
        return;
      }
      lastTap = { id: tid, t: now2 };
    }
    var iq = e.target.closest('[data-igq]'); if (iq) {
      var qid = iq.dataset.igq, openQ = function (px) { if (px.story) { if (igLive(px)) igStory(px.by, false, px.id); else igStory(ignDp(px), true, px.id); } else igDetail(px.id); };
      var px = igFind(qid);
      if (px) openQ(px); else Promise.resolve(loadInsta()).catch(function () {}).then(function () { var p2 = igFind(qid); if (p2) openQ(p2); else toast('지워진 글입니다'); });        // 인스타를 아직 안 읽었으면 읽고 나서
      return; }        // 스토리는 그 자리에서 그 장면부터 열림
    var qg = e.target.closest('[data-qgo]'); if (qg) { jumpTo(qg.dataset.qgo); return; }
    var cv = e.target.closest('[data-callv]'); if (cv) { callScript(cv.dataset.callv); return; }
    var cb = e.target.closest('[data-callback]'); if (cb) { SND.start(); callFrom(room); return; }
    var vb = e.target.closest('[data-ver]'); if (vb) { switchVer(+vb.dataset.ver); return; }
    var bk = e.target.closest('.mpback'); if (bk) { var dd = bk.closest('details'); if (dd) { dd.open = false; var w0 = dd.closest('.mp3w'); if (w0) delete stOpen[w0.dataset.stid]; } return; }
    var ste = e.target.closest('[data-stedit]');
    if (ste && !(window.getSelection && String(window.getSelection()).length)) {      // 상태 칸 눌러서 고치기
      var sm = find(ste.dataset.stedit); if (!sm) return;
      var stTxt = (sm.state || []).map(function (kv) { return String(kv[0]).replace('옷차림', '의상').replace('자세·위치', '자세') + ': ' + kv[1]; }).join('\n');
      var stSave = function (v) {
        if (v == null) return;
        var ns = v.split('\n').map(function (ln) { var i = ln.indexOf(':'); return i > 0 ? [ln.slice(0, i).trim(), ln.slice(i + 1).trim()] : null; }).filter(function (kv) { return kv && kv[0] && kv[1]; });
        change(sm.id, function (x) { if (ns.length) x.state = ns; else delete x.state; });
      };
      if (!inlineEdit(ste.closest('.mp3w') || ste.closest('.nvst') || ste, stTxt, stSave)) editBox('상태 고치기', stTxt).then(stSave);
      return;
    }
    var nva = e.target.closest('[data-nva]'); if (nva) {
      haptic(); var k = nva.dataset.nva, mid = nva.dataset.mid;
      if (k === 'regen') regenMenu();
      else if (k === 'cont') { if (!busyR[room]) contMenu(); }
      else if (k === 'bm') toggleBm(mid);
      else if (k === 'del') delMsg(mid);
      else if (k === 'rc') receipt(find(mid));
      return;
    }
    var mg = e.target.closest('[data-get]');
    if (mg) { haptic(); change(mg.dataset.get, function (x) { x.money = Object.assign({}, x.money, { got: true }); }); toast('받았습니다'); return; }
    var rtb = e.target.closest('[data-retry]'); if (rtb) { if (rtb.classList.contains('spin')) return; haptic(); rtb.classList.add('spin'); toast('다시 요청했습니다'); failed = {}; var r0 = room; setTimeout(function () { fire(r0, true); }, 350); return; }
    var avp = e.target.closest('.pic .av[data-pid]'); if (avp) { openFriend(avp.dataset.pid); return; }
    var ph = e.target.closest('.photo img');
    if (ph) { var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = ph.src; v.onclick = function () { v.remove(); }; document.body.appendChild(v); }
  });
  log.addEventListener('dblclick', function (e) { var o = e.target.closest('.ooc'); if (o) openEdit(o.dataset.id); });

  // 사진
  var PLUS = [
    { k: 'album', label: '사진', bg: '#2fb36a', svg: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M6.5 16l3.5-4 3 3 2-2 2.5 3"/><circle cx="15" cy="9" r="1.3"/>' },
    { k: 'camera', label: '카메라', bg: '#7d8794', svg: '<path d="M4 8.5A2 2 0 0 1 6 6.5h1.8l1.2-2h6l1.2 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.2"/>' },
    { k: 'pcard', label: '사진 설명', bg: '#5b8fd6', svg: '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 10h8M8 14h5"/>' },
    { k: 'cont', label: '이어서 진행', bg: '#c98a3a', svg: '<path d="M6 6l6 6-6 6M13 6l6 6-6 6"/>' },
    { k: 'suggest', label: '자동 답변', bg: '#7a8a9e', svg: '<path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>' },
    { k: 'call', label: '전화', bg: '#3f8f6b', svg: '<path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/>' },
    { k: 'cap', label: '캡처', bg: '#4f6b8a', svg: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>' },
    { k: 'gift', label: '선물하기', bg: '#c0524a', svg: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M3 9h18v-3H3zM12 6v14"/>' },
    { k: 'loc', label: '위치', bg: '#4a8a6a', svg: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>' },
    { k: 'link', label: '링크', bg: '#7a6bb0', svg: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>' },
    { k: 'plan', label: '일정', bg: '#5b7fc2', svg: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>' },
    { k: 'money', label: '송금', bg: '#3d7a5a', svg: '<rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M8 10l1.6 4.5L12 10l2.4 4.5L16 10M7.5 12h9"/>' },
    { k: 'voice', label: '음성메시지', bg: '#3f7f94', svg: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>' },
    { k: 'omok', label: '오목', bg: '#8a6a3f', svg: '<path d="M4 8h16M4 12h16M4 16h16M8 4v16M12 4v16M16 4v16"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/>' },
    { k: 'start', label: '장면 시작', bg: '#5d7a6a', svg: '<path d="M8 5.5v13l10.5-6.5z"/>' },
    { k: 'end', label: '장면 끝내기', bg: '#6f6a64', svg: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>' },
    { k: 'ooc', label: 'OOC 지시', bg: '#8d6bc7', svg: '<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H10l-4 3v-3H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/><path d="M8.5 11h7"/>' },
    { k: 'skip', label: '스킵', bg: '#5f7d95', svg: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.6 2M10 3h4"/>' },
    { k: 'letter', label: '오늘 편지', bg: '#d65b5b', svg: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>' }
  ];
  $('#bPhoto').onclick = function () {
    var TEXTK = ['album', 'camera', 'pcard', 'gift', 'money', 'loc', 'plan', 'link', 'call', 'voice', 'cap', 'letter', 'omok'];      // 문자방
    var FACEK = ['album', 'pcard', 'cap', 'cont', 'suggest', 'ooc', 'skip', 'start', 'end', 'omok'];      // 현실방
    var items = PLUS.filter(function (it) {
      if (PC && it.k === 'camera') return false;
      if (roomInfo(room).face) return FACEK.indexOf(it.k) >= 0;
      if (TEXTK.indexOf(it.k) < 0) return false;
      return it.k !== 'letter' || (room === 'main' && !ms().letters[letterDay()]);
    });
    layer.className = 'layer'; layer.innerHTML = '<div class="sheet plussheet pl2"><i class="grab"></i><div class="pltop"></div><div class="plgs"></div></div>'; layer.hidden = false;
    var sh = $('.sheet', layer), top = $('.pltop', sh), gs = $('.plgs', sh), by = {};
    swipeDown(sh, null, closeLayer);
    items.forEach(function (it) { by[it.k] = it; });
    var run = function (k) { if (k === 'album' || k === 'camera') { plusAct(k); return; } closeLayer(); plusAct(k); };
    var ic = function (it) { return '<span class="plri" style="background:' + it.bg + '"><svg viewBox="0 0 24 24">' + it.svg + '</svg></span>'; };
    var big = ['camera', 'album'].filter(function (k) { return by[k]; });
    top.style.gridTemplateColumns = big.length > 1 ? '1fr 1fr' : '1fr';
    big.forEach(function (k) { var it = by[k], b = document.createElement('button'); b.type = 'button'; b.className = 'pltile'; b.innerHTML = ic(it) + '<b></b>'; b.lastChild.textContent = k === 'album' ? '앨범' : it.label; b.onclick = function () { run(k); }; top.appendChild(b); });
    var GROUPS = roomInfo(room).face
      ? [['pcard', 'cap'], ['cont', 'suggest', 'skip'], ['ooc', 'omok'], ['start', 'end']]
      : [['gift', 'money'], ['pcard', 'cap', 'letter'], ['call', 'voice', 'omok'], ['loc', 'plan', 'link']];
    GROUPS.forEach(function (g) {
      g = g.filter(function (k) { return by[k]; }); if (!g.length) return;
      var box = document.createElement('div'); box.className = 'plg';
      g.forEach(function (k) { var it = by[k], b = document.createElement('button'); b.type = 'button'; b.className = 'plr'; b.innerHTML = ic(it) + '<span></span>'; b.lastChild.textContent = it.label; b.onclick = function () { run(k); }; box.appendChild(b); });
      gs.appendChild(box);
    });
  };
  async function endScene() { var lm = store.chat[store.chat.length - 1]; if (lm && lm.sceneEnd) { toast('이미 끝났습니다'); return; } var nt = await editBox('다음 장면 지침', '', true); if (nt == null) return; var sm = { sceneEnd: true }; if (nt.trim()) sm.note = nt.trim().slice(0, 500); send(sm); toast('장면을 끝냈습니다'); }
  function sceneBox(place) {        // 장면 시작: 장소 + 지침
    return new Promise(function (res) {
      layer.className = 'layer mid';
      layer.innerHTML = '<div class="box ebs scbox"><h3>장면 시작</h3><input class="eline scpl" placeholder="장소" maxlength="40"><textarea placeholder="이번 장면 지침"></textarea><button type="button" class="plsh scap" aria-pressed="false"><span>따로 있는 장면</span><i></i></button><div class="acts"><button class="btn" type="button">취소</button><button class="btn pri" type="button">시작</button></div></div>';
      var pl = $('.scpl', layer), ta = $('textarea', layer); pl.value = place || ''; layer.hidden = false; grow(ta, 140); ta.oninput = function () { grow(ta, 140); }; (place ? ta : pl).focus();
      var bs = layer.querySelectorAll('.acts button');
      bs[0].onclick = function () { closeLayer(); res(null); };
      var ap = $('.scap', layer); ap.onclick = function () { ap.setAttribute('aria-pressed', ap.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); };
      bs[1].onclick = function () { var v = { place: pl.value.trim(), note: ta.value.trim(), apart: ap.getAttribute('aria-pressed') === 'true' }; closeLayer(); res(v); };
    });
  }
  async function startScene() {        // 장면 시작: 앞 장면이 안 끝났으면 끝내고, 장소 · 이번 장면 지침을 붙여 새로 시작
    var lastPl = ''; store.chat.slice().reverse().some(function (m) { var f = (m.state || []).filter(function (p) { return p[0] === '장소'; })[0]; if (f) { lastPl = f[1]; return true; } return false; });
    var sc = await sceneBox(lastPl); if (sc == null) return; var nt = sc.note;
    var lm = store.chat[store.chat.length - 1];
    if (store.chat.length && !(lm && (lm.sceneEnd || lm.sceneStart))) send({ sceneEnd: true });
    var sm = { sceneStart: true }; if (nt.trim()) sm.note = nt.trim().slice(0, 500); if (sc.place) { sm.place = sc.place.slice(0, 40); sm.state = [['장소', sm.place]]; } if (sc.apart) sm.apart = true;
    send(sm);
  }
  function plusAct(k) {
    if (k === 'album') { $('#fileIn').removeAttribute('capture'); $('#fileIn').click(); }
    else if (k === 'camera') { $('#fileIn').setAttribute('capture', 'environment'); $('#fileIn').click(); }
    else if (k === 'pcard') {
      editBox('사진 설명', '', true).then(function (v) { v = (v || '').replace(/[()]/g, ' ').trim(); if (v) send({ text: '(사진: ' + v + ')' }); });
    }
    else if (k === 'ooc') {
      var pre = tIn.value ? tIn.value.replace(/\s*$/, ' ') : '';
      tIn.value = pre + '*OOC: *'; grow(tIn, 130); bSend.disabled = false; tIn.focus();
      var pos = tIn.value.length - 1; try { tIn.setSelectionRange(pos, pos); } catch (e) {}
    }
    else if (k === 'letter') { go('vLetter'); makeLetter(letterDay(), false); }
    else if (k === 'cont') setTimeout(contMenu, 180);
    else if (k === 'end') endScene();
    else if (k === 'start') startScene();
    else if (k === 'regen') { if (!lastReply()) toast('다시 할 답장이 없습니다'); else setTimeout(regenMenu, 180); }
    else if (k === 'skip') setTimeout(skipTime, 180);
    else if (k === 'money') setTimeout(moneyBox, 180);
    else if (k === 'omok') setTimeout(omokBox, 180);
    else if (k === 'gift' || k === 'loc' || k === 'plan' || k === 'link' || k === 'voice') setTimeout(function () { shareBox(k); }, 180);
    else if (k === 'suggest') autoReply();
    else if (k === 'call') { SND.start(); setTimeout(function () { callFrom(room); }, 150); }
    else if (k === 'cap') { var lm = store.chat[store.chat.length - 1]; startCap(lm && lm.id); }
  }
  $('#fileIn').onchange = function () { var fs = Array.from(this.files || []); this.value = ''; sendPhotos(fs); };
  async function sendPhotos(fs) {
    fs = fs.filter(function (f) { return /^image\//.test(f.type); }).slice(0, 10); if (!fs.length) return;
    if ($('.plussheet', layer)) closeLayer();
    toast(fs.length > 1 ? '사진 ' + fs.length + '장 올리는 중' : '사진 올리는 중');
    for (var i = 0; i < fs.length; i++) {
      try { var up = await Core.uploadImage(fs[i], 'chat'); send({ img: up.path, land: up.land }); } catch (e) { fail(e); break; }
    }
  }
  // 사진 붙여넣기(Ctrl+V), 끌어다 놓기: 미리 보고 보내기
  function photoAsk(fs) {
    fs = fs.filter(function (f) { return /^image\//.test(f.type); }).slice(0, 10); if (!fs.length || curTab !== 'vChat') return;
    var urls = fs.map(function (f) { return URL.createObjectURL(f); });
    layer.className = 'layer mid'; layer.hidden = false;
    layer.innerHTML = '<div class="box pasteb"><div class="pimgs">' + urls.map(function (u) { return '<img src="' + u + '" alt="">'; }).join('') + '</div>'
      + '<div class="btns"><button class="btn" type="button" data-p="no">취소</button><button class="btn pri" type="button" data-p="ok">보내기</button></div></div>';
    var done = function (ok) { closeLayer(); urls.forEach(URL.revokeObjectURL); document.removeEventListener('keydown', key, true); if (ok) sendPhotos(fs); else tIn.focus(); };
    var key = function (e) { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', key, true);
    layer.querySelector('[data-p=ok]').onclick = function () { done(true); };
    layer.querySelector('[data-p=no]').onclick = function () { done(false); };
    layer.onclick = function (e) { if (e.target === layer) done(false); };
  }
  document.addEventListener('paste', function (e) {
    if (curTab !== 'vChat' || !ready) return;
    var fs = Array.from((e.clipboardData && e.clipboardData.files) || []).filter(function (f) { return /^image\//.test(f.type); });
    if (!fs.length) return; e.preventDefault(); photoAsk(fs);
  });
  $('#vChat').addEventListener('dragover', function (e) { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) { e.preventDefault(); $('#vChat').classList.add('dropping'); } });
  $('#vChat').addEventListener('dragleave', function (e) { if (!e.relatedTarget || !$('#vChat').contains(e.relatedTarget)) $('#vChat').classList.remove('dropping'); });
  $('#vChat').addEventListener('drop', function (e) { $('#vChat').classList.remove('dropping'); var fs = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (fs.length) { e.preventDefault(); photoAsk(fs); } });

  // ------------------------------------------------------------ 꾹 누르기
  var pressT = null, pressX = 0, pressY = 0;
  function target(e) { return e.target.closest('.stk[data-id],.b[data-id],.pcard[data-id],.photo[data-id],.ooc[data-id],.skipline[data-id],.arkc[data-id],.money[data-id],.actl[data-id]'); }
  log.addEventListener('pointerdown', function (e) {
    var el = target(e); if (!el || el.closest('.typing') || capSel || PC) return;      // PC는 꾹 누르기 없이 우클릭만
    if (el.classList.contains('nvb')) return;      // 현실방 글: 꾹 누르면 글자 선택, 메뉴는 한 번 톡
    pressX = e.clientX; pressY = e.clientY;
    el.classList.add('pressing');
    pressT = setTimeout(function () { pressT = null; el.classList.remove('pressing'); msgMenu(el.dataset.id, el); }, 450);
  });
  log.addEventListener('pointermove', function (e) { if (pressT && (Math.abs(e.clientX - pressX) > 8 || Math.abs(e.clientY - pressY) > 8)) { clearTimeout(pressT); pressT = null; } });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { log.addEventListener(ev, function () { clearTimeout(pressT); pressT = null; log.querySelectorAll('.pressing').forEach(function (x) { x.classList.remove('pressing'); }); }); });
  log.addEventListener('contextmenu', function (e) { var el = target(e); if (el) { e.preventDefault(); if (PC && !capSel) { msgMenu(el.dataset.id, el); return; } if (pressT) { clearTimeout(pressT); pressT = null; el.classList.remove('pressing'); msgMenu(el.dataset.id, el); } } });

  function find(id) { return store.chat.find(function (x) { return x.id === id; }); }
  log.addEventListener('click', function (e) { if (e.target.closest('[data-arkgo]')) { haptic(); arkAct('ward'); } });
  function msgMenu(id, el) {
    var m = find(id); if (!m) return;
    if (m.skip || m.cont || m.money || m.ark) return skipMenu(m, el);
    var items = [
      { icon: 'reply', label: '답장', run: function () { setReply(m); setTimeout(function () { tIn.focus(); }, 80); } },
      { icon: 'bm', label: m.bm ? '북마크 빼기' : '북마크', run: function () { toggleBm(id); } },
      { icon: 'copy', label: '복사', run: function () { navigator.clipboard.writeText(vis(m.text)).then(function () { toast('복사했습니다'); }, function () { toast('복사를 못 했습니다'); }); } },
      { icon: 'edit', label: '수정', run: function () { openEdit(id); } },
      { icon: 'cap', label: '캡처', run: function () { startCap(id); } },
      { icon: 'del', label: '여러 개 삭제', del: true, run: function () { startCap(id, 'del'); } },
    ].concat(m.from === 'ai' && lastReply() && lastReply().ai.indexOf(m) >= 0 ? [{ icon: 'redo', label: '다시 답하기', run: function () { setTimeout(regenMenu, 60); } }] : []).concat([
      { icon: 'branch', label: '여기서 분기', run: function () { branchFrom(id); } },
    ].concat(m.from === 'ai' && m.img && (m.caption || m.nai) ? [
      { icon: 'redo', label: '다시 그리기', run: function () { redrawMsg(m, false); } },
      { icon: 'edit', label: '태그 고쳐서 그리기', run: function () { setTimeout(function () { redrawMsg(m, true); }, 60); } }
    ].concat(m.nai && (cfg.nai_styles || []).length ? [{ icon: 'redo', label: '그림체 바꿔 그리기', run: function () { stMenu(m, redrawMsg); } }] : []) : []).concat(m.rc ? [{ icon: 'info', label: '영수증', run: function () { receipt(m); } }] : []).concat([
      { icon: 'del', label: '삭제', del: true, run: function () { delMsg(id); } }
    ]));
    if (roomInfo(room).novel) items = items.filter(function (it) { return it.icon !== 'reply'; });      // 현실방엔 답장 없음
    reactFor = m; if (el && !el.classList.contains('nvb')) popMenu(el, items); else menu(items); reactFor = null;   // 현실방 글은 말풍선처럼 띄우지 않고 메뉴만
  }
  // 그림 다시 뽑기 · 프롬 고쳐서 다시 그리기 (NovelAI)
  function naiFixed() {        // 내가 정해 둔 태그 (그림체 · 외모 · 시대 · 품질): 고치기 창에선 숨기고 그대로 둠
    var src = (cfg.nai_styles || []).map(function (x) { return x.t; }).concat([cfg.nai_style, cfg.nai_look, cfg.user_look, '2000s (style), y2k', 'masterpiece, best quality']);
    Object.keys(cfg.people || {}).forEach(function (k) { src.push((cfg.people[k] || {}).nai_look); });
    Object.keys(cfg.personas || {}).forEach(function (k) { src.push((cfg.personas[k] || {}).look); });
    var set = {}; src.forEach(function (t) { String(t || '').split(',').forEach(function (x) { x = x.trim().toLowerCase(); if (x) set[x] = 1; }); });
    return set;
  }
  function stClean(t) { return String(t || '').replace(/[\r\n]+/g, ' ').trim().replace(/^,+|,+$/g, ''); }
  function stSwap(nai, id) {        // 태그 맨 앞에 붙은 그림체만 다른 그림체로 갈아 끼움
    var all = [cfg.nai_style].concat((cfg.nai_styles || []).map(function (x) { return x.t; })).map(stClean).filter(Boolean).sort(function (a, b) { return b.length - a.length; }), rest = String(nai || '');
    var hit = all.filter(function (t) { return rest === t || rest.indexOf(t + ',') === 0; })[0];
    if (hit) rest = rest.slice(hit.length);
    rest = rest.replace(/^[,\s]+/, '');
    var to = stClean(id === 'base' ? cfg.nai_style : ((cfg.nai_styles || []).filter(function (x) { return x.id === id; })[0] || {}).t);
    return [to, rest].filter(Boolean).join(', ');
  }
  function stMenu(x, go2) { setTimeout(function () { menu([{ label: '기본', run: function () { go2(x, { pr: stSwap(x.nai, 'base') }); } }].concat((cfg.nai_styles || []).map(function (y) { return { label: y.n || '이름 없음', run: function () { go2(x, { pr: stSwap(x.nai, y.id) }); } }; }))); }, 60); }
  async function nai2(m, edit) {
    if (edit && edit.pr) return edit.pr;
    if (!edit) return '';
    var fx = naiFixed(), toks = String(m.nai || '').split(',').map(function (x) { return x.replace(/^\s*(?:\d+[.)]|[-*•·])(?=\s)\s*/, '').trim(); }).filter(function (x) { return x && !/^\d+[.)]?$/.test(x); });      // 1. 같은 번호 조각은 버림
    var mine = toks.filter(function (t) { return !fx[t.toLowerCase()]; });
    var v = await editBox('그림 태그', mine.join(', '));
    if (v == null) return null; v = v.trim();
    if (!v) { toast('태그를 넣어 주세요'); return null; }
    var at = -1, out = [];
    toks.forEach(function (t, i) { if (fx[t.toLowerCase()]) out.push(t); else if (at < 0) { at = out.length; } });
    if (at < 0) at = out.length;
    out.splice.apply(out, [at, 0].concat(v.split(',').map(function (x) { return x.trim(); }).filter(Boolean)));
    return out.join(', ');
  }
  async function redrawMsg(m, edit) {
    var pr = await nai2(m, edit); if (pr == null) return;
    var r = room;
    try { await Core.modifyJSON(RP(r), EMPTY(), function (d) { norm(d); d.chat.forEach(function (x) { if (x.id === m.id) { if (pr) x.naiReq = pr; else delete x.naiReq; x.drawing = true; } }); return d; }, '다시 그리기'); } catch (e) { fail(e); return; }
    toast('다시 그리는 중입니다');
    Core.runAI('draw', { room: r, date: m.id }).then(function (res) { if (res !== 'success') toast('그림을 못 그렸습니다'); if (room === r) reloadChat(); }).catch(fail);
  }
  async function redrawPost(x, edit) {
    var pr = await nai2(x, edit); if (pr == null) return;
    igSave(function (d) { var y = d.posts.filter(function (z) { return z.id === x.id; })[0]; if (y) { if (pr) y.naiReq = pr; else delete y.naiReq; y.drawing = true; } }, function () {
      toast('다시 그리는 중입니다');
      Core.runAI('draw', { room: 'main', date: 'ig:' + x.id }).then(function (res) { if (res !== 'success') toast('그림을 못 그렸습니다'); loadInsta(); }).catch(fail);
    });
  }
  // 답마다 영수증
  function receipt(m) {
    var rc = m && m.rc; if (!rc) { toast('이 답엔 기록이 없습니다'); return; }
    var mn = (AI_MODELS.filter(function (o) { return o[0] === rc.model; })[0] || [0, rc.model])[1];
    var row = function (k, v, cls) { return '<div class="rcr' + (cls ? ' ' + cls : '') + '"><span>' + esc(k) + '</span><b>' + v + '</b></div>'; };
    var cost = costOf(rc.model, rc), tin = (rc.in || 0) + (rc.cr || 0) + (rc.cw || 0);
    layer.className = 'layer mid'; layer.hidden = false;
    layer.innerHTML = '<div class="box rcpt"><h3>영수증</h3>'
      + row('모델', esc(mn)) + row('답 글자 수', (rc.chars || 0).toLocaleString() + '자')
      + row('입력', tin.toLocaleString() + ' 토큰' + (rc.cr ? '<small>캐시 ' + rc.cr.toLocaleString() + '</small>' : ''))
      + row('출력', (rc.out || 0).toLocaleString() + ' 토큰') + (rc.n > 1 ? row('호출', rc.n + '번 (기억 정리 포함)') : '')
      + row('비용', '$' + cost.toFixed(4), 'tot') + '</div>';
    layer.onclick = function (e) { if (e.target === layer) closeLayer(); };
  }
  // 방 안에서 바로 보는 기억
  function memSheet(r) {
    if (roomInfo(r).face && pairOf(r) && pairOf(r).id) r = pairOf(r).id;      // 현실방은 문자방과 같은 기억
    var st = stores[r] || EMPTY(), mm = st.memory || {};
    layer.className = 'layer mid'; layer.hidden = false;
    layer.innerHTML = '<div class="box memx"><div class="mxh"><h3>기억</h3><small></small></div><textarea spellcheck="false"></textarea><div class="mxb"><button type="button" class="mxr">다시 정리</button><button type="button" class="mxs" disabled>저장</button></div></div>';
    var ta = layer.querySelector('textarea'), sv = layer.querySelector('.mxs'), rn = layer.querySelector('.mxr');
    var upto = mm.upto || '', n = (st.chat || []).filter(function (q) { return q.at > upto; }).length;
    layer.querySelector('small').textContent = '다음 정리까지 ' + Math.max(0, +C('memory_every') - n) + '개';
    ta.value = mm.summary || '';
    if (!stores[r]) Core.readJSON(RP(r), EMPTY()).then(function (x) { var d = x.data || {}; if (ta.isConnected && sv.disabled !== false) ta.value = (d.memory || {}).summary || ''; }).catch(function () {});
    ta.oninput = function () { sv.disabled = false; };
    sv.onclick = async function () {
      var v = ta.value.trim(); sv.disabled = true;
      try { await Core.modifyJSON(RP(r), EMPTY(), function (d) { norm(d); d.memory = Object.assign({}, d.memory, { summary: v, edited: true }); }, '기억 수정'); if (stores[r]) stores[r].memory = Object.assign({}, stores[r].memory, { summary: v, edited: true }); toast('저장했습니다'); }
      catch (err) { fail(err); sv.disabled = false; }
    };
    rn.onclick = async function () {
      rn.disabled = true; rn.textContent = '정리하는 중'; var old = (stores[r] || {}).updated_at, res;
      try { res = await Core.runAI('memory', { room: r }); } catch (err) { res = 'failure'; fail(err); }
      if (res === 'success') { try { setStore(r, await Core.reloadUntilChanged(RP(r), EMPTY(), old)); if (ta.isConnected) { ta.value = (stores[r].memory || {}).summary || ''; sv.disabled = true; } } catch (err) { fail(err); } }
      else toast('정리를 못 했습니다');
      if (rn.isConnected) { rn.disabled = false; rn.textContent = '다시 정리'; }
    };
    layer.onclick = function (e) { if (e.target === layer) closeLayer(); };
  }
  // 현실방 글자 크기, 지문/대사 색 (기기마다)
  function selDef() { var a = getComputedStyle(document.documentElement).getPropertyValue('--acc').trim(); return /^#[0-9a-f]{6}$/i.test(a) ? a : '#8a6f5c'; }
  var TXC = ['#2b2522', '#5c534d', '#8a817a', '#9a2b2b', '#b5523b', '#3d5a80', '#4a6a8a', '#3f5446', '#6b4f7a', '#ffffff'];
  var BGC = ['#fbf8f3', '#f3ede3', '#ece6dc', '#eef1f5', '#e9eef3', '#eef2ec', '#2b2724', '#1f232a', '#121212'];
  var SELC = ['#f3c6c6', '#f5dfb0', '#cfe3c4', '#c4dcef', '#d9cdee', '#e6e0da'];
  function swRow(k, label, list) {
    var cur = (nvGet(k) || '').toLowerCase();
    return '<div class="rcr nvswr"><span>' + label + '</span><div class="nvsw" data-k="' + k + '"><button type="button" class="nvsd" data-c="" aria-pressed="' + !cur + '">기본</button>'
      + list.map(function (c) { return '<button type="button" data-c="' + c + '" style="background:' + c + '" aria-pressed="' + (cur === c) + '"></button>'; }).join('')
      + '<label class="nvsc' + (cur && list.indexOf(cur) < 0 ? ' on' : '') + '"' + (cur && list.indexOf(cur) < 0 ? ' style="background:' + cur + '"' : '') + '><input type="color" value="' + (/^#[0-9a-f]{6}$/.test(cur) ? cur : '#888888') + '"></label></div></div>';
  }
  function nvText(r) {
    var base = PC ? 17.5 : 15.5, cur = parseFloat(nvGet('size')) || base;
    var ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#222';
    var hex = function (c) { return /^#[0-9a-f]{6}$/i.test(c) ? c : '#333333'; };
    layer.className = 'layer mid'; layer.hidden = false;
    layer.innerHTML = '<div class="box rcpt nvtx"><h3>화면</h3>'
      + '<label class="rcr"><span>글씨체</span><select id="nvf">' + FONTS.map(function (f) { return '<option value="' + esc(f[0]) + '"' + (f[0] === curFont('novel') ? ' selected' : '') + '>' + esc(f[1]) + '</option>'; }).join('') + '</select></label>'
      + '<div class="rcr"><span>글자 크기</span><b id="nvzV">' + cur + '</b></div><input type="range" id="nvz" min="13" max="24" step="0.5" value="' + cur + '">'
      + '<div class="rcr"><span>자간</span><b id="nvlsV">' + (nvGet('ls') || '0') + '</b></div><input type="range" id="nvls" min="-0.05" max="0.1" step="0.01" value="' + (nvGet('ls') || 0) + '">'
      + '<div class="rcr"><span>행간</span><b id="nvlhV">' + (nvGet('lh') || '1.85') + '</b></div><input type="range" id="nvlh" min="1.3" max="2.4" step="0.05" value="' + (nvGet('lh') || 1.85) + '">'
      + swRow('narr', '지문 색', TXC) + swRow('dial', '대사 색', TXC) + swRow('me', '내 글 색', TXC) + swRow('sel', '드래그 색', SELC) + swRow('bg', '배경 색', BGC)
      + '<div class="rcr"><span>배경 덮개</span><span class="seg" id="nvveil">' + [['light', '밝게'], ['dark', '어둡게'], ['none', '없음']].map(function (o) { return '<button type="button" data-v="' + o[0] + '" aria-pressed="' + ((nvGet('veil') || 'light') === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</span></div>'
      + '<button type="button" class="rcr nvbg"><span>배경 사진</span><b>' + (bgOf(r || room) ? '바꾸기' : '고르기') + '</b></button>'
      + '<button type="button" class="nvrst">기본으로</button></div>';
    $('#nvf').onchange = function () { setFont('novel', this.value); };
    $('#nvveil').onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; nvSet('veil', b.dataset.v === 'light' ? '' : b.dataset.v); this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); applyRoomBg(); };
    $('#nvls').oninput = function () { $('#nvlsV').textContent = this.value; nvSet('ls', +this.value ? this.value : ''); };
    $('#nvlh').oninput = function () { $('#nvlhV').textContent = this.value; nvSet('lh', this.value == 1.85 ? '' : this.value); };
    layer.querySelector('.nvbg').onclick = function () { bgMenu(r || room); };
    $('#nvz').oninput = function () { $('#nvzV').textContent = this.value; nvSet('size', this.value == base ? '' : this.value); };
    layer.querySelectorAll('.nvsw').forEach(function (w) {
      var k = w.dataset.k, mark = function (c) { w.querySelectorAll('[data-c]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.c === c); }); var lc = w.querySelector('.nvsc'); var custom = c && !w.querySelector('[data-c="' + c + '"]'); lc.classList.toggle('on', !!custom); lc.style.background = custom ? c : ''; };
      w.onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; nvSet(k, b.dataset.c); mark(b.dataset.c); };
      w.querySelector('input').oninput = function () { nvSet(k, this.value); mark(this.value.toLowerCase()); };
    });
    layer.querySelector('.nvrst').onclick = function () { ['size', 'narr', 'dial', 'sel', 'ls', 'lh', 'me', 'bg'].forEach(function (k) { nvSet(k, ''); }); closeLayer(); };
    layer.onclick = function (e) { if (e.target === layer) closeLayer(); };
  }
  // 여기서 분기: 이 메시지까지 복사한 새 방
  async function branchFrom(id) {
    var r = room, x = roomInfo(r), i = store.chat.findIndex(function (m) { return m.id === id; }); if (i < 0) return;
    if (!(await ask('여기서 분기하시겠습니까?', '이 메시지까지 똑같이 복사한 새 방이 생깁니다. 원래 방은 그대로입니다.', '분기'))) return;
    var copy = store.chat.slice(0, i + 1).map(function (m) { return JSON.parse(JSON.stringify(m)); });
    var nid = 'r' + Date.now().toString(36), lastMe = copy.filter(function (m) { return m.from === 'ai'; }).pop();
    var pv = roomMe(r), mem = x.group ? x.members : [x.pid];
    try {
      await Core.modifyJSON(RP(nid), EMPTY(), function (d) { norm(d); d.chat = copy; d.memory = JSON.parse(JSON.stringify(store.memory || {})); d.answered_upto = lastMe ? lastMe.at : ''; return d; }, '분기');
      await saveRooms(function (rs) { rs.push({ id: nid, name: x.name.replace(/ \(분기\d*\)$/, '') + ' (분기)', members: mem, era: x.era === 'now' ? 'now' : '', persona: pv === 'me' ? undefined : pv.slice(3), face: x.face || undefined, novel: x.novel || undefined, imp: x.imp || undefined, pair: (groups().find(function (g) { return g.id === r; }) || {}).pair || undefined }); });
      toast('분기했습니다'); openRoom(nid);
    } catch (e) { fail(e); }
  }
  // 지운 대화가 이미 기억에 들어갔으면 기억에서도 빼기 (뒤에서 기억 다시 정리)
  function forgetMark(d, gone) {
    var up = (d.memory && d.memory.upto) || '';
    var f = gone.filter(function (x) { return x && x.at && up && x.at <= up && (x.text || '').trim(); })
      .map(function (x) { return { id: x.id, at: x.at, from: x.from, text: String(x.text).slice(0, 600) }; });
    if (f.length) d.forget = (d.forget || []).concat(f).slice(-200);
    return f.length;
  }
  function forgetRun(r) { Core.runAI('memory', { room: r }).then(function (res) { if (res === 'success') Core.reloadUntilChanged(RP(r), EMPTY(), (stores[r] || {}).updated_at).then(function (d) { setStore(r, d); }).catch(function () {}); }).catch(function () {}); }
  async function delMsg(id) {
    if (!(await ask(roomInfo(room).face ? '이 글을 지우시겠습니까?' : '이 말풍선을 지우시겠습니까?', '', '삭제', true))) return;
    store.chat = store.chat.filter(function (x) { return x.id !== id; }); renderChat();
    var r = room, fg = 0;
    Core.modifyJSON(RP(), EMPTY(), function (d) { norm(d); fg = forgetMark(d, d.chat.filter(function (x) { return x.id === id; })); d.chat = d.chat.filter(function (x) { return x.id !== id; }); }, '삭제').then(function () { if (fg) forgetRun(r); }).catch(function (e) { fail(e); reloadChat(); });
  }
  // 대화 캡처: 말풍선을 골라서 한 장 그림으로
  var capSel = null, capMode = 'cap';
  var CAPR = '.row[id]:not(.typing),.skipline[id],.arkc[id]';        // 고를 수 있는 것: 말풍선 줄 · 가운데 줄 · 카드
  function capRowOf(el) { var r = el.closest('.row,.day.skipline,.arkc'); return r && r.id ? r.id.slice(2) : ''; }
  function startCap(id, mode) {
    capMode = mode || 'cap';
    capSel = {}; if (id && capMode === 'del') capSel[id] = 1;        // 캡처는 아무것도 안 고른 채로 시작 (삭제는 누른 말풍선부터)
    var keep = holdPos(id);
    $('#vChat').classList.add('capmode'); keep();
    var bar = document.createElement('div'); bar.className = 'capbar';
    bar.innerHTML = '<button type="button" class="cx">취소</button><span class="cn"></span><button type="button" class="cok' + (capMode === 'del' ? ' del' : '') + '">' + (capMode === 'del' ? '삭제' : PC ? '캡처' : '저장') + '</button>';
    if (capMode !== 'del' && PC) { var cb = document.createElement('button'); cb.type = 'button'; cb.className = 'cok ccp'; cb.textContent = '복사'; cb.onclick = doCopy; bar.insertBefore(cb, bar.querySelector('.cok')); var gp = document.createElement('span'); gp.className = 'cbtns'; bar.insertBefore(gp, cb); gp.appendChild(cb); gp.appendChild(bar.querySelector('.cok:not(.ccp)')); }
    $('#vChat').appendChild(bar);
    bar.querySelector('.cx').onclick = endCap;
    bar.querySelector('.cok:not(.ccp)').onclick = capMode === 'del' ? doDel : doCap;        // 복사 버튼도 .cok이라 첫 번째를 집으면 복사가 캡처로 덮어써짐
    paintCap();
  }
  // 고른 말풍선 글로 복사
  function doCopy() {
    var x = roomInfo(room), me = roomMe(room);
    var rows = store.chat.filter(function (m) { return capSel && capSel[m.id] && !m.hide; });
    var txt = rows.map(function (m) {
      if (m.ark) return '(' + arkLabel(m.ark) + (m.ark.n != null ? ' ' + m.ark.n + '%' : '') + ')'; if (m.skip) return '(' + m.skip + ')';
      var t = m.sticker ? '(이모티콘)' : m.photo || m.img ? (vis(m.text) || '(사진)') : vis(m.text);
      if (!t) return '';
      if (x.face) return t;
      return pname(m.from === 'me' ? me : (x.group ? (m.who || x.members[0]) : (x.pid || 'main'))) + ': ' + t;
    }).filter(Boolean).join(x.face ? '\n\n' : '\n');
    navigator.clipboard.writeText(txt).then(function () { toast('복사했습니다'); endCap(); }, function () { toast('복사를 못 했습니다'); });
  }
  // 모드 바뀌어도 보던 말풍선이 그 자리에 있게
  function holdPos(id) {
    var el = (id && document.getElementById('m-' + id)) || null, lr = log.getBoundingClientRect();
    if (!el) { var rows = log.querySelectorAll(CAPR); for (var i = 0; i < rows.length; i++) { if (rows[i].getBoundingClientRect().bottom > lr.top) { el = rows[i]; break; } } }
    var y0 = el ? el.getBoundingClientRect().top : 0;
    return function () { if (!el || !el.isConnected) return; var fix = function () { if (el.isConnected) log.scrollTop += el.getBoundingClientRect().top - y0; }; fix(); requestAnimationFrame(fix); setTimeout(fix, 60); setTimeout(fix, 260); };
  }
  function endCap() { var keep = holdPos(); capSel = null; $('#vChat').classList.remove('capmode'); keep(); var b = $('.capbar'); if (b) b.remove(); log.querySelectorAll('.capon').forEach(function (x) { x.classList.remove('capon'); }); }
  function paintCap() {
    if (!capSel) return;
    log.querySelectorAll(CAPR).forEach(function (r) { r.classList.toggle('capon', !!capSel[r.id.slice(2)]); });
    var n = Object.keys(capSel).length, c = $('.capbar .cn');
    if (c) c.textContent = n ? n + '개 선택' : '';
    document.querySelectorAll('.capbar .cok').forEach(function (b) { b.disabled = !n; });
  }
  function capRows() {        // 고를 수 있는 줄. 현실방은 한 메시지가 지문 · 말풍선 여러 줄로 나뉘어 같은 id를 쓰니까 id마다 한 번만
    var seen = {}, out = []; [].forEach.call(log.querySelectorAll(CAPR), function (x) { if (!seen[x.id]) { seen[x.id] = 1; out.push(x); } }); return out;
  }
  function capIdx(rows, r) { for (var k = 0; k < rows.length; k++) if (rows[k].id === r.id) return k; return -1; }
  log.addEventListener('click', function (e) {
    if (!capSel) return;
    var r = e.target.closest(CAPR); if (!r || r.classList.contains('typing')) return;
    e.stopPropagation(); e.preventDefault();
    if (log.dataset.capdrag) return;
    var id = r.id.slice(2);
    var rows = capRows(), b = capIdx(rows, r);
    var on = rows.map(function (x, k) { return capSel[x.id.slice(2)] ? k : -1; }).filter(function (k) { return k >= 0; });
    var setR = function (a, z) { capSel = {}; for (var k = Math.min(a, z); k <= Math.max(a, z); k++) capSel[rows[k].id.slice(2)] = 1; };
    if (!on.length) capSel[id] = 1;                                   // 처음: 하나
    else if (on.length === 1) { if (on[0] === b) delete capSel[id]; else setR(on[0], b); }        // 둘째: 거기까지 한 번에
    else {                                                             // 그다음: 바깥 누르면 늘리고, 안쪽 누르면 가까운 끝을 거기로
      var lo = on[0], hi = on[on.length - 1];
      if (b < lo) setR(b, hi); else if (b > hi) setR(lo, b);
      else if (b === lo) setR(lo + 1, hi); else if (b === hi) setR(lo, hi - 1);
      else if (b - lo <= hi - b) setR(b, hi); else setR(lo, b);
    }
    capLast = id; haptic(); paintCap();
  }, true);
  var capLast = null;
  // 드래그로 한 번에 고르기: 왼쪽 동그라미 줄에서 끌거나, 말풍선을 잠깐 누르고 끌면 범위 선택
  (function () {
    var dr = null, holdT = 0, raf = 0, lastY = 0;
    function rowAt(y) {
      var rows = log.querySelectorAll(CAPR), best = null;
      for (var i = 0; i < rows.length; i++) { var b = rows[i].getBoundingClientRect(); if (y >= b.top - 2 && y <= b.bottom + 2) return rows[i]; if (b.top > y) { best = best || rows[i]; } }
      return null;
    }
    function apply() {
      if (!dr) return;
      var rows = capRows(), a = capIdx(rows, dr.start), cur = rowAt(lastY), b = cur ? capIdx(rows, cur) : dr.lastIdx;
      if (b < 0 || a < 0) return; dr.lastIdx = b;
      var sel = {}; Object.keys(dr.base).forEach(function (k) { sel[k] = 1; });
      for (var i = Math.min(a, b); i <= Math.max(a, b); i++) { var id = rows[i].id.slice(2); if (dr.on) sel[id] = 1; else delete sel[id]; }
      var n0 = Object.keys(capSel).length; capSel = sel; if (Object.keys(sel).length !== n0) haptic(); paintCap();
    }
    function edge() {
      if (!dr) return; var b = log.getBoundingClientRect(), v = 0;
      if (lastY < b.top + 60) v = -Math.ceil((b.top + 60 - lastY) / 6); else if (lastY > b.bottom - 60) v = Math.ceil((lastY - b.bottom + 60) / 6);
      if (v) { log.scrollTop += v; apply(); }
      raf = requestAnimationFrame(edge);
    }
    function begin(r) {
      var id = r.id.slice(2), base = {}; Object.keys(capSel).forEach(function (k) { base[k] = 1; });
      dr = { start: r, on: !capSel[id], base: base, lastIdx: -1, moved: false }; delete dr.base[id];
      apply(); haptic(); raf = requestAnimationFrame(edge);
    }
    var sx = 0, sy = 0, sr = null;
    log.addEventListener('touchstart', function (e) {
      if (!capSel || e.touches.length > 1) return;
      var t = e.touches[0], r = e.target.closest(CAPR); if (!r || r.classList.contains('typing')) return;
      sx = t.clientX; sy = t.clientY; lastY = sy; sr = r;
      if (t.clientX - log.getBoundingClientRect().left < 44) { begin(r); return; }
      holdT = setTimeout(function () { if (sr) begin(sr); }, 280);
    }, { passive: true });
    log.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (!dr) { if (holdT && (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8)) { clearTimeout(holdT); holdT = 0; sr = null; } return; }
      e.preventDefault(); lastY = t.clientY; dr.moved = true; apply();
    }, { passive: false });
    function stop(e) {
      clearTimeout(holdT); holdT = 0; sr = null;
      if (!dr) return; cancelAnimationFrame(raf);
      if (!dr.moved) {        // 끌지 않고 뗐으면 그냥 누른 것: 되돌리고 톡 눌렀을 때 규칙(처음 → 끝까지 한 번에)대로
        var sid = dr.start.id.slice(2), sel0 = dr.base; if (!dr.on) sel0[sid] = 1; capSel = sel0; dr = null; paintCap(); return;
      }
      dr = null; log.dataset.capdrag = '1'; setTimeout(function () { delete log.dataset.capdrag; }, 400);
    }
    log.addEventListener('touchend', stop); log.addEventListener('touchcancel', stop);
    // 마우스: 누른 채로 끌면 범위 선택
    var md = null;
    log.addEventListener('mousedown', function (e) {
      if (!capSel || e.button !== 0) return; var r = e.target.closest(CAPR); if (!r || r.classList.contains('typing')) return;
      md = { r: r, x: e.clientX, y: e.clientY }; e.preventDefault();
    });
    window.addEventListener('mousemove', function (e) {
      if (!md) return; lastY = e.clientY;
      if (!dr) { if (Math.abs(e.clientY - md.y) < 6 && Math.abs(e.clientX - md.x) < 6) return; begin(md.r); }
      apply();
    });
    window.addEventListener('mouseup', function () { if (!md) return; md = null; if (dr) stop(); });
  })();
  async function doDel() {
    var ids = Object.keys(capSel || {}); if (!ids.length) return;
    if (!(await ask(ids.length + '개를 지우시겠습니까?', '', '삭제', true))) return;
    var set = {}; ids.forEach(function (i) { set[i] = 1; }); endCap();
    store.chat = store.chat.filter(function (x) { return !set[x.id]; }); renderChat();
    var r = room, fg = 0;
    Core.modifyJSON(RP(), EMPTY(), function (d) { norm(d); fg = forgetMark(d, d.chat.filter(function (x) { return set[x.id]; })); d.chat = d.chat.filter(function (x) { return !set[x.id]; }); }, '삭제').then(function () { if (fg) forgetRun(r); }).catch(function (e) { fail(e); reloadChat(); });
    toast('지웠습니다');
  }
  async function clearChat(r) {
    var x = roomInfo(r);
    if (!(await ask(x.name + ' 대화를 모두 지우시겠습니까?', '기억도 같이 지워집니다. 되돌릴 수 없습니다.', '모두 지우기', true))) return;
    try {
      setStore(r, await Core.modifyJSON(RP(r), EMPTY(), function (d) {
        norm(d); d.chat = []; d.answered_upto = ''; delete d.forget;
        if (d.memory && d.memory.summary) { d.memory_log = (d.memory_log || []).concat([d.memory]).slice(-40); }
        d.memory = { summary: '', upto: '', at: new Date().toISOString() };
      }, '대화 지우기'));
      readAt[r] = ''; saveRead(); if (room === r) renderChat(true); renderRooms(); toast('지웠습니다');
    } catch (e) { fail(e); }
  }
  async function doCap() {
    var ids = Object.keys(capSel || {}); if (!ids.length) return;
    var ok = $('.capbar .cok'); if (ok) { ok.disabled = true; ok.textContent = '만드는 중'; }
    try {
      if (!window.htmlToImage) await loadScript('lib/html-to-image.js');
      var V = $('#vChat'), w = log.clientWidth, sheet = document.createElement('div');
      sheet.className = 'capsheet'; sheet.style.width = w + 'px';
      // 캡처는 웹폰트를 못 넣어서 기본 글꼴로 바뀜 → 처음부터 그 글꼴로 줄을 맞춰 둬야 글자가 안 밀림
      sheet.style.fontFamily = /iPhone|iPad|Mac/.test(navigator.userAgent) ? '-apple-system,"Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif' : 'Pretendard,"Malgun Gothic",sans-serif';
      var cs = getComputedStyle(log), vs = getComputedStyle(V);
      sheet.style.backgroundColor = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : (vs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? vs.backgroundColor : getComputedStyle(document.body).backgroundColor);
      var bgi = vs.backgroundImage !== 'none' ? vs.backgroundImage : cs.backgroundImage;
      if (bgi && bgi !== 'none') { sheet.style.backgroundImage = bgi; sheet.style.backgroundSize = 'cover'; sheet.style.backgroundPosition = 'center'; }
      var vw = document.createElement('div'); vw.id = 'vChat'; vw.className = V.className.replace(/\bcapmode\b/, ''); vw.style.cssText = 'display:block;height:auto;background:none;position:static';      // 화면이랑 같은 모양 규칙(#vChat …)이 캡처에도 먹게
      var inner = document.createElement('div'); inner.id = 'log'; inner.className = log.className; inner.style.cssText = 'height:auto;overflow:visible'; vw.appendChild(inner); sheet.appendChild(vw);
      var lastDay = '';
      store.chat.forEach(function (m) {
        if (!capSel[m.id]) return;
        var src = document.getElementById('m-' + m.id); if (!src) return;
        var c = src.cloneNode(true); c.removeAttribute('id'); c.classList.remove('capon', 'shit', 'scur', 'flash'); c.style.transform = ''; c.style.transition = ''; c.style.opacity = ''; c.querySelectorAll('.unr,.retry,[data-arkgo]').forEach(function (x) { x.remove(); });
        inner.appendChild(c);
      });
      // 아이폰은 blob 주소 그림을 캡처에 못 넣어서, 그림을 전부 data 주소로 바꿔 둠
      var toData = function (u) { return fetch(u).then(function (r) { return r.blob(); }).then(function (b) { return new Promise(function (ok) { var fr = new FileReader(); fr.onload = function () { ok(fr.result); }; fr.onerror = function () { ok(u); }; fr.readAsDataURL(b); }); }).catch(function () { return u; }); };
      await Promise.all(Array.from(sheet.querySelectorAll('img')).map(function (im) {
        var u = im.getAttribute('src') || ''; if (!u) return null;
        return (u.indexOf('data:') === 0 ? Promise.resolve(u) : toData(im.src)).then(function (d) { im.src = d; return im.decode ? im.decode().catch(function () {}) : null; });
      }));
      var bgu = /url\("?(blob:[^")]+)"?\)/.exec(sheet.style.backgroundImage || ''); if (bgu) sheet.style.backgroundImage = 'url("' + (await toData(bgu[1])) + '")';
      sheet.style.position = 'fixed'; sheet.style.left = '-10000px'; sheet.style.top = '0';
      document.body.appendChild(sheet);
      var opt = { pixelRatio: Math.min(3, window.devicePixelRatio || 2), cacheBust: false, skipFonts: true, style: { position: 'static', left: '0', top: '0', transform: 'none' } };
      await htmlToImage.toBlob(sheet, opt).catch(function () {});        // 아이폰은 앞의 몇 번은 그림이 빠질 때가 있어서 여러 번
      await htmlToImage.toBlob(sheet, opt).catch(function () {});
      var blob = await htmlToImage.toBlob(sheet, opt);
      sheet.remove(); endCap();
      if (!blob) throw new Error('캡처를 못 만들었습니다');
      var file = new File([blob], '체리톡_' + stamp().slice(0, 16).replace(/[-:T]/g, '') + '.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      var v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = '<img alt="">'; v.firstChild.src = URL.createObjectURL(blob); v.onclick = function () { v.remove(); }; document.body.appendChild(v);
      toast('사진을 꾹 눌러서 저장하세요');
    } catch (e) {
      var s2 = $('.capsheet'); if (s2) s2.remove();
      toast((e && e.message) || '캡처를 못 했습니다'); if (ok) { ok.disabled = false; ok.textContent = '캡처'; }
    }
  }
  function skipMenu(m, el) {
    popMenu(el, [{ icon: 'cap', label: '캡처', run: function () { startCap(m.id); } }, { icon: 'del', label: '삭제', del: true, run: function () {
      store.chat = store.chat.filter(function (x) { return x.id !== m.id; }); renderChat();
      Core.modifyJSON(RP(), EMPTY(), function (d) { norm(d); d.chat = d.chat.filter(function (x) { return x.id !== m.id; }); }, '삭제').catch(function (e) { fail(e); reloadChat(); });
    } }]);
  }
  var IC = {
    go: '<path d="M5 12h13M13 6l6 6-6 6"/>',
    meet: '<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="8" r="3"/><path d="M2.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8M13 14.4c1-.5 2.2-.6 3.5-.6 2.7 0 4.9 1.8 5.5 4.8"/>',
    clock: '<circle cx="12" cy="13" r="7"/><path d="M12 9.5v3.5l2.5 1.8M10 3.5h4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
    cal: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    ff: '<path d="M4 6l7 6-7 6zM12 6l7 6-7 6z"/>',
    plus: '<circle cx="12" cy="12" r="8"/><path d="M12 8.5v7M8.5 12h7"/>',
    bang: '<path d="M12 5v9"/><circle cx="12" cy="18.5" r=".6"/>',
    alarm: '<path d="M6 18V12a6 6 0 0 1 12 0v6M4 18h16M12 3v1.5M4.5 6l1 1M19.5 6l-1 1"/>',
    redo: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4v4h-4"/>',
    char: '<circle cx="12" cy="8" r="3.5"/><path d="M5.5 20c.7-3.6 3.3-5.5 6.5-5.5s5.8 1.9 6.5 5.5"/>',
    me: '<circle cx="12" cy="8" r="3.5"/><path d="M5.5 20c.7-3.6 3.3-5.5 6.5-5.5s5.8 1.9 6.5 5.5"/><path d="M16.5 4.5l1.5 1.5 3-3"/>',
    style: '<path d="M5 6h14M5 11h10M5 16h7"/>',
    pen: '<path d="M4.5 19.5l1-4L15 6a2 2 0 0 1 3 3l-9.5 9.5z"/>'
  };
  function richMenu(title, items) {
    layer.className = 'layer'; layer.innerHTML = '<div class="sheet rich"><i class="grab"></i><h3></h3></div>'; layer.hidden = false;
    var sh = $('.sheet', layer); $('h3', sh).textContent = title; swipeDown(sh, sh, closeLayer);
    items.forEach(function (it) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'mi rmi';
      b.innerHTML = '<span class="ric"><svg viewBox="0 0 24 24">' + IC[it.ic] + '</svg></span><span class="rtx"><b></b><small></small></span>' + (it.more ? '<svg class="chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>' : '');
      b.querySelector('b').textContent = it.label; b.querySelector('small').textContent = it.desc || '';
      b.onclick = function () { closeLayer(); if (it.more) setTimeout(it.run, 180); else it.run(); }; sh.appendChild(b);
    });
  }
  var SKIPS = ['30분 뒤', '몇 시간 뒤', '그날 저녁', '그날 밤', '다음 날 아침', '며칠 뒤', '일주일 뒤', '한 달 뒤', '일 년 뒤'];
  function skipTime() {
    var items = SKIPS.map(function (t) { return { label: t, run: function () { send({ skip: t }); } }; });
    items.push({ label: '직접 쓰기', run: async function () { var v = await editLine('건너뛸 시간', ''); if (v && v.trim()) send({ skip: v.trim().slice(0, 40) }); } });
    menu(items);
  }
  var CONT = [
    { k: 'basic', ic: 'go', label: '기본', desc: '앞 대화에 이어서 먼저 연락' },
    { k: 'meet', ic: 'meet', label: '만남', desc: '직접 만나게 되는 쪽으로' },
    { k: 'time', ic: 'clock', label: '시간 건너뛰기', desc: '', more: true },
    { k: 'pass', ic: 'ff', label: '건너뛰기', desc: '지금 벌어지는 일은 끝난 걸로 치고' },
    { k: 'third', ic: 'plus', label: '제3자 개입', desc: '다른 인물이 자연스럽게 끼어듦' },
    { k: 'happen', ic: 'bang', label: '해프닝', desc: '가벼운 해프닝이 생김' },
    { k: 'urgent', ic: 'alarm', label: '긴급상황', desc: '급하고 심각한 일이 생김' }
  ];
  function contMenu() {
    richMenu('이어서 진행', CONT.filter(function (c) { return c.k !== 'pass' || roomInfo(room).face; }).map(function (c) {
      return { ic: c.ic, label: c.label, desc: c.desc, more: c.more, run: function () {
        if (c.k === 'time') skipTime();
        else if (c.k === 'nextday') send({ skip: '다음 날' });
        else if (c.k === 'week') send({ skip: '일주일 뒤' });
        else if (c.k === 'month') send({ skip: '한 달 뒤' });
        else if (c.k === 'year') send({ skip: '일 년 뒤' });
        else send({ cont: c.k, contLabel: c.label });
      } };
    }));
  }
  // 다시 답하기: 마지막 답장 묶음을 지우고 지시와 함께 다시 부름
  function lastReply() {
    var ch = store.chat, i = ch.length - 1, ai = [];
    var marker = function (m) { return m.hid || (m.from === 'me' && !vis(m.text) && !m.img && !m.sticker && !m.money); };   // 이어서 진행·다시 답하기 같은 보이지 않는 표시, 숨긴 이전 답
    while (i >= 0 && marker(ch[i])) i--;
    while (i >= 0 && ((ch[i].from === 'ai' && !ch[i].hid) || (marker(ch[i]) && ai.length === 0))) { if (ch[i].from === 'ai' && !ch[i].hid) ai.unshift(ch[i]); i--; }
    if (!ai.length) return null;
    var j = i; while (j >= 0 && (ch[j].from === 'me' || ch[j].hid)) j--;
    return { ai: ai, upto: j >= 0 ? ch[j].at : '' };
  }
  var REGEN = [
    { k: 'basic', ic: 'redo', label: '기본', desc: '그냥 다시 답하기' },
    { k: 'char', ic: 'char', label: '캐릭터 설정 재확인', desc: '캐릭터 설정을 다시 보고 답하기' },
    { k: 'me', ic: 'me', label: '내 프로필 재확인', desc: '나에 대한 정보를 다시 보고 답하기' },
    { k: 'style', ic: 'style', label: '문체 재확인', desc: '말투, 쓰는 법을 다시 보고 답하기' },
    { k: 'custom', ic: 'pen', label: '직접 입력', desc: '원하는 지시를 직접 쓰기', more: true }
  ];
  function regenMenu() {
    richMenu('다시 답하기', REGEN.map(function (g) {
      return { ic: g.ic, label: g.label, desc: g.desc, more: g.more, run: async function () {
        var note = '';
        if (g.k === 'custom') { note = await editBox('다시 답할 방향', '', true); if (!note || !note.trim()) return; note = note.trim(); }
        regen(g.k, note);
      } };
    }));
  }
  async function regen(k, note) {
    var r = room, lr = lastReply(); if (!lr) { toast('다시 할 답장이 없습니다'); return; }
    if (busyR[r]) { toast('답장 쓰는 중입니다'); return; }
    var ids = lr.ai.map(function (m) { return m.id; }), mk = { id: uid('m'), from: 'me', text: '', at: stamp(), dev: DEV, regen: k, regenNote: note || '' };
    var alt = 'v' + lr.upto, vs = store.chat.filter(function (x) { return x.hid && x.alt === alt; }).map(function (x) { return x.ver || 1; });
    var cur = lr.ai[0].ver || (vs.length ? Math.max.apply(null, vs) + 1 : 1);
    var hide = function (m) { if (ids.indexOf(m.id) >= 0) { m.hid = true; m.alt = alt; m.ver = cur; } };      // 이전 답은 지우지 않고 숨겨 둠 (넘겨 보기)
    store.chat.forEach(hide); store.chat.push(mk); store.answered_upto = lr.upto; renderChat(true);
    try {
      await Core.modifyJSON(RP(r), EMPTY(), function (d) { norm(d); d.chat.forEach(hide); d.chat.push(mk); d.answered_upto = lr.upto; }, '다시 답하기');
      fire(r);
    } catch (e) { fail(e); reloadChat(); }
  }
  function verInfo() {
    var lr = lastReply(); if (!lr) return null;
    var alt = 'v' + lr.upto, hid = store.chat.filter(function (x) { return x.hid && x.alt === alt; }); if (!hid.length) return null;
    var vs = []; hid.forEach(function (x) { var v = x.ver || 1; if (vs.indexOf(v) < 0) vs.push(v); });
    var cur = lr.ai[0].ver || (Math.max.apply(null, vs) + 1); if (vs.indexOf(cur) < 0) vs.push(cur); vs.sort(function (a, b) { return a - b; });
    return { alt: alt, vs: vs, cur: cur, lr: lr };
  }
  async function switchVer(dir) {
    var vi = verInfo(); if (!vi || busyR[room]) return;
    var k = vi.vs.indexOf(vi.cur) + dir; if (k < 0 || k >= vi.vs.length) return;
    var to = vi.vs[k], ids = vi.lr.ai.map(function (m) { return m.id; });
    var sw = function (x) { if (ids.indexOf(x.id) >= 0) { x.hid = true; x.alt = vi.alt; x.ver = vi.cur; } else if (x.hid && x.alt === vi.alt && (x.ver || 1) === to) { delete x.hid; } };
    store.chat.forEach(sw); renderChat();
    try { await Core.modifyJSON(RP(), EMPTY(), function (d) { norm(d); d.chat.forEach(sw); }, '답 넘기기'); } catch (e) { fail(e); reloadChat(); }
  }
  function setReact(id, em) {
    change(id, function (x) { if (em) { x.react = em; x.fav = true; } else { delete x.react; delete x.fav; } });
  }
  function pickEmoji(id) {
    layer.className = 'layer mid';
    layer.innerHTML = '<div class="box"><h3>이모지</h3><input class="emin" inputmode="text" enterkeyhint="done" autocomplete="off"><div class="acts"><button class="btn" type="button">취소</button><button class="btn pri" type="button">달기</button></div></div>';
    layer.hidden = false;
    var inp = $('.emin', layer), bs = layer.querySelectorAll('.acts button'); inp.focus();
    var done = function () {
      var v = inp.value.trim(); closeLayer(); if (!v) return;
      var seg = (window.Intl && Intl.Segmenter) ? Array.from(new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(v), function (x) { return x.segment; })[0] : Array.from(v)[0];
      setReact(id, seg);
    };
    bs[0].onclick = closeLayer; bs[1].onclick = done;
    inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); done(); } };
  }
  // 그 자리에서 고치기 (뜨는 창 없이)
  function inlineEdit(el, value, done) {
    if (!el) return false;
    var box = document.createElement('div'); box.className = 'ined';
    box.innerHTML = '<textarea spellcheck="false"></textarea><div class="inb"><button type="button" class="ix">취소</button><button type="button" class="io">저장</button></div>';
    var ta = box.firstChild; ta.value = value;
    el.style.display = 'none'; el.parentNode.insertBefore(box, el.nextSibling);
    var fit = function () { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };
    var inLog = log.contains(el), keep = function () { if (inLog) edKeep(); else box.scrollIntoView({ block: 'nearest' }); };
    ta.oninput = function () { fit(); keep(); }; setTimeout(function () { fit(); ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); keep(); }, 30);
    var end = function () { box.remove(); el.style.display = ''; if (inLog && rcWait) { rcWait = false; renderChat(); } };
    box.querySelector('.ix').onclick = end;
    box.querySelector('.io').onclick = function () { var v = ta.value; end(); done(v); };
    return true;
  }
  async function openEdit(id) {
    var m = find(id); if (!m) return;
    var el = log.querySelector('.b[data-id="' + id + '"]');
    var save = function (v) { if (v === null || v === m.text) return; change(id, function (x) { x.text = v; x.edited = true; }); };
    if (!inlineEdit(el, m.text || '', save)) save(await editBox('수정', m.text || ''));
  }
  function change(id, fn) {
    var m = find(id); if (m) fn(m); renderChat();
    Core.modifyJSON(RP(), EMPTY(), function (d) { norm(d); var x = d.chat.find(function (y) { return y.id === id; }); if (x) fn(x); }, '수정').catch(function (e) { fail(e); reloadChat(); });
  }

  // ------------------------------------------------------------ 검색 · 하트
  function jumpTo(id) {
    closeLayer();
    var idx = store.chat.findIndex(function (x) { return x.id === id; });
    if (idx < 0) { toast('지워진 메시지입니다'); return; }
    if (idx < store.chat.length - shown || !document.getElementById('m-' + id)) { shown = store.chat.length - idx + 20; renderChat(); }
    var el = document.getElementById('m-' + id); if (!el) { toast('메시지를 못 찾았습니다'); return; }
    var put = function () { var e2 = document.getElementById('m-' + id); if (e2) e2.scrollIntoView({ block: 'center' }); };
    put(); requestAnimationFrame(put); [120, 400, 900].forEach(function (t) { setTimeout(put, t); });      // 창 닫히고 사진이 불러와지면서 밀려도 그 자리로
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }
  document.addEventListener('touchstart', function () {}, { passive: true });   // 아이폰에서 눌림 효과(:active) 켜기
  // 크게 본 사진: 위아래로 끌면 따라오다가 놓으면 닫힘
  function viewerSwipe(v) {
    if (v.classList.contains('pgal')) return;
    var im = v.querySelector('img'), sy = 0, sx = 0, dy = 0, t0 = 0, on = false;
    v.addEventListener('touchstart', function (e) { if (e.touches.length !== 1) { on = false; return; } on = true; sy = e.touches[0].clientY; sx = e.touches[0].clientX; dy = 0; t0 = Date.now(); im.style.transition = 'none'; v.style.transition = 'none'; }, { passive: true });
    v.addEventListener('touchmove', function (e) {
      if (!on || e.touches.length !== 1) return;
      dy = e.touches[0].clientY - sy; var dx = e.touches[0].clientX - sx;
      if (e.cancelable) e.preventDefault();
      var k = Math.min(1, Math.abs(dy) / 500);
      im.style.transform = 'translate(' + dx * 0.4 + 'px,' + dy + 'px) scale(' + (1 - k * 0.25) + ')';
      v.style.backgroundColor = 'rgba(0,0,0,' + (1 - k * 0.9).toFixed(3) + ')';
    }, { passive: false });
    var end = function () {
      if (!on) return; on = false;
      var fast = Math.abs(dy) / Math.max(1, Date.now() - t0) > 0.5;
      if (Math.abs(dy) > 110 || (fast && Math.abs(dy) > 30)) {
        im.style.transition = 'transform .22s ease-in,opacity .22s'; v.style.transition = 'background-color .22s';
        im.style.transform = 'translateY(' + (dy > 0 ? innerHeight : -innerHeight) + 'px) scale(.8)'; im.style.opacity = '0'; v.style.backgroundColor = 'rgba(0,0,0,0)';
        setTimeout(function () { v.remove(); }, 220);
      } else if (Math.abs(dy) > 4) {
        im.style.transition = 'transform .35s cubic-bezier(.2,1.3,.4,1)'; v.style.transition = 'background-color .25s';
        im.style.transform = ''; v.style.backgroundColor = '';
      }
    };
    v.addEventListener('touchend', end); v.addEventListener('touchcancel', end);
  }
  new MutationObserver(function (ms) { ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.classList && n.classList.contains('viewer')) viewerSwipe(n); }); }); }).observe(document.body, { childList: true });
  // 왼쪽 가장자리에서 오른쪽으로 밀어서 뒤로 (손 따라 움직이고, 아래 화면이 살짝 따라옴)
  function swipeBack(el, onBack, opt) {
    opt = opt || {};
    var sx = 0, sy = 0, dx = 0, t0 = 0, on = false, locked = false, under = null;
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1 || (opt.when && !opt.when())) return;
      var t = e.touches[0], anyX = opt.layer && layer.classList.contains('rside') && !e.target.closest('.ristrip, input, textarea');   // 옆 메뉴는 아무 데서나 밀어서 닫기
      if (t.clientX > 36 && !anyX) return;
      sx = t.clientX; sy = t.clientY; dx = 0; t0 = Date.now(); on = true; locked = false;
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (!on) return;
      var t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
      if (!locked) {
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { on = false; return; }
        if (mx < 8) return;
        locked = true; el.style.transition = 'none'; el.classList.add('sbdrag');
        under = opt.under ? opt.under() : null;
        if (under) { under.style.transition = 'none'; under.style.transform = 'translateX(-25%)'; }
      }
      dx = Math.max(0, mx); e.preventDefault();
      var W = el.offsetWidth, k = Math.min(1, dx / W);
      el.style.transform = 'translateX(' + dx + 'px)';
      if (under) under.style.transform = 'translateX(' + (-25 + k * 25) + '%)';
      if (opt.layer) layer.style.background = 'rgba(0,0,0,' + (0.38 * (1 - k)).toFixed(3) + ')';
    }, { passive: false });
    function end() {
      if (!on) return; on = false; if (!locked) return;
      var W = el.offsetWidth, v = dx / Math.max(1, Date.now() - t0), done = dx > W * 0.35 || v > 0.6;
      var tr = 'transform .24s cubic-bezier(.2,.8,.2,1)';
      el.style.transition = tr + ',box-shadow .24s'; el.style.transform = done ? 'translateX(' + W + 'px)' : 'translateX(0)';
      if (under) { under.style.transition = tr; under.style.transform = done ? 'translateX(0)' : 'translateX(-25%)'; }
      if (opt.layer) { layer.style.transition = 'background .24s'; layer.style.background = done ? 'rgba(0,0,0,0)' : ''; }
      if (done) haptic();
      setTimeout(function () {
        if (done) onBack();
        el.style.transition = ''; el.style.transform = ''; el.classList.remove('sbdrag');
        if (under) { under.remove(); under = null; }
        if (opt.layer) { layer.style.transition = ''; layer.style.background = ''; }
      }, 250);
    }
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }
  // 설정 안쪽 → 설정 첫 화면이 아래에서 따라 나옴
  function setUnder() {
    var V = $('#vSet'), u = V.cloneNode(true); u.removeAttribute('id'); u.classList.add('sbunder');
    u.querySelectorAll('[id]').forEach(function (x) { x.removeAttribute('id'); });
    var h = u.querySelector('.shome'); if (h) h.hidden = false;
    u.querySelectorAll('details.sec').forEach(function (d) { d.hidden = true; });
    var tt = u.querySelector('.top .ttl'); if (tt) tt.textContent = '설정';
    u.querySelectorAll('.top .back').forEach(function (x) { x.hidden = true; });
    var r = V.getBoundingClientRect(); u.style.cssText = 'position:fixed;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;z-index:1;pointer-events:none';
    document.body.appendChild(u); return u;
  }
  swipeBack($('#vSet'), function () { showSec(''); }, { when: function () { return !!curSec && layer.hidden; }, under: setUnder });
  function slideClose() {
    var f = $('.full', layer); if (!f) { closeLayer(); return; }
    f.style.transition = 'transform .24s cubic-bezier(.2,.8,.2,1)'; f.style.transform = f.classList.contains('fprof') ? 'translateY(100%)' : 'translateX(100%)';
    layer.style.transition = 'background .24s'; layer.style.background = 'rgba(0,0,0,0)';
    setTimeout(function () { layer.style.transition = ''; layer.style.background = ''; closeLayer(); }, 240);
  }
  function midFull(title) {        // 가운데 뜨는 창 (옆에서 밀려 나오지 않게)
    layer.className = 'layer mid'; layer.hidden = false;
    layer.innerHTML = '<div class="box mfull"><header><b></b><button class="ic" type="button" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header><div class="mfs"></div></div>';
    $('header b', layer).textContent = title;
    $('.mfull header button', layer).onclick = closeLayer;
    layer.onclick = function (e) { if (e.target === layer) closeLayer(); };
    return $('.mfs', layer);
  }
  function full(title, withQuery) {
    layer.className = 'layer'; layer.hidden = false;
    layer.innerHTML = '<div class="full"><header class="top"><button class="ic back" type="button" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>'
      + (withQuery ? '<input class="q" type="search" enterkeyhint="search">' : '<b class="ttl"></b>') + '</header><div class="scroll"></div></div>';
    if (!withQuery) $('.ttl', layer).textContent = title;
    $('.back', layer).onclick = slideClose;
    swipeBack($('.full', layer), closeLayer, { layer: true });
    return $('.scroll', layer);
  }
  function hitHTML(m, q) {
    var t = vis(m.text) || (m.img ? '사진' : m.omok ? '오목' : m.money ? '송금 ' + won(m.money.amt) : m.sticker ? '이모티콘' : 'OOC'), s = esc(t);
    if (q) { var re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); s = s.replace(re, function (x) { return '<mark>' + x + '</mark>'; }); }
    var who = m.from === 'me' ? pname(roomMe(room)) : pname(roomInfo(room).group ? (m.who || 'main') : (roomInfo(room).pid || 'main'));
    return '<button class="hit" type="button" data-go="' + esc(m.id) + '"><small>' + esc(who) + ' · ' + dayLabel(dayOf(m.at)) + ' ' + timeLabel(m.at) + '</small><span>' + s + '</span></button>';
  }
  // 북마크: 넣을 때 제목 (비우면 제목 없이)
  function toggleBm(id) {
    var m = find(id); if (!m) return;
    if (m.bm) { change(id, function (x) { delete x.bm; }); toast('북마크 뺐습니다'); return; }
    editLine('북마크 제목', '').then(function (v) { if (v == null) return; v = String(v).trim().slice(0, 40); change(id, function (x) { x.bm = v || true; }); toast('북마크했습니다'); });
  }
  function bookmarks() {
    var box = full('북마크');
    var list = store.chat.filter(function (m) { return m.bm; }).reverse();
    box.innerHTML = list.length ? list.map(function (m) { return '<div class="bmrow">' + (typeof m.bm === 'string' ? '<b class="bmt">' + esc(m.bm) + '</b>' : '') + hitHTML(m) + '<button type="button" class="bmed" data-bmed="' + esc(m.id) + '" aria-label="제목 바꾸기"><svg viewBox="0 0 24 24"><path d="M4.5 19.5l1-4L15 6a2 2 0 0 1 3 3l-9.5 9.5z"/></svg></button></div>'; }).join('') : '<div class="empty">아직 없습니다</div>';
    box.onclick = function (e) {
      var ed = e.target.closest('[data-bmed]');
      if (ed) { var mm = find(ed.dataset.bmed); editLine('북마크 제목', typeof mm.bm === 'string' ? mm.bm : '').then(function (v) { if (v == null) return; v = String(v).trim().slice(0, 40); change(mm.id, function (x) { x.bm = v || true; }); setTimeout(bookmarks, 50); }); return; }
      var b = e.target.closest('[data-go]'); if (b) jumpTo(b.dataset.go);
    };
  }
  $('#bFav').onclick = function () {
    var box = full('반응');
    var list = store.chat.filter(function (m) { return m.fav || m.react; }).reverse();
    box.innerHTML = list.length ? list.map(function (m) { return hitHTML(m); }).join('') : '<div class="empty">아직 없습니다</div>';
    box.onclick = function (e) { var b = e.target.closest('[data-go]'); if (b) jumpTo(b.dataset.go); };
  };
  // 대화 검색: 위에 검색줄만 띄우고, 채팅은 그대로 보이면서 위아래로 찾아감
  var sHits = [], sIdx = -1;
  function closeSearch() {
    var sb = $('.sbar'); if (sb) sb.remove();
    log.querySelectorAll('.shit').forEach(function (x) { x.classList.remove('shit', 'scur'); });
    sHits = []; sIdx = -1;
  }
  function paintHits() {
    log.querySelectorAll('.shit').forEach(function (x) { x.classList.remove('shit', 'scur'); });
    sHits.forEach(function (id, i) { var el = document.getElementById('m-' + id); if (el) { el.classList.add('shit'); if (i === sIdx) el.classList.add('scur'); } });
    var c = $('.sbar .scnt'); if (c) c.textContent = sHits.length ? (sIdx + 1) + '/' + sHits.length : ($('.sbar input').value.trim() ? '0' : '');
    var up = $('.sbar .sup'), dn = $('.sbar .sdn'); if (up) up.disabled = sIdx <= 0; if (dn) dn.disabled = sIdx < 0 || sIdx >= sHits.length - 1;
  }
  function goHit(i) {
    if (!sHits.length) return; sIdx = Math.max(0, Math.min(sHits.length - 1, i));
    var id = sHits[sIdx], idx = store.chat.findIndex(function (x) { return x.id === id; });
    if (idx < store.chat.length - shown) { shown = store.chat.length - idx + 20; renderChat(); }
    var el = document.getElementById('m-' + id); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    paintHits();
  }
  $('#bSearch').onclick = function () {
    if ($('.sbar')) { $('.sbar input').focus(); return; }
    var sb = document.createElement('div'); sb.className = 'sbar';
    sb.innerHTML = '<label class="sfield"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/></svg><input type="search" enterkeyhint="search" placeholder="대화 검색"><span class="scnt"></span></label>'
      + '<button type="button" class="ic sup" aria-label="이전" disabled><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>'
      + '<button type="button" class="ic sdn" aria-label="다음" disabled><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>'
      + '<button type="button" class="sx" aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg></button>';
    $('#vChat .chat-top').appendChild(sb);
    var q = $('input', sb), tm = null;
    q.focus();
    q.oninput = function () {
      clearTimeout(tm); tm = setTimeout(function () {
        var v = q.value.trim().toLowerCase();
        sHits = v ? store.chat.filter(function (m) { return vis(m.text).toLowerCase().indexOf(v) >= 0; }).map(function (m) { return m.id; }) : [];
        sIdx = sHits.length - 1; if (sHits.length) goHit(sIdx); else paintHits();
      }, 180);
    };
    q.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); if (sIdx > 0) goHit(sIdx - 1); } };
    $('.sup', sb).onclick = function () { goHit(sIdx - 1); };
    $('.sdn', sb).onclick = function () { goHit(sIdx + 1); };
    $('.sx', sb).onclick = closeSearch;
  };
  $('#bReload').onclick = function () { if (!busyR[room]) reloadChat(); };
  async function pullRooms() {
    pullRead();
    await Promise.all(roomList().map(function (x) { return x.id; }).map(function (id) { return Core.readJSON(RP(id), EMPTY()).then(function (x) { setStore(id, x.data); }).catch(function () {}); }));
    previewAt = 0; renderRooms(); loadPreviews();
  }
  async function pullCfg() { var x = await Core.readJSON(CFG, {}); cfg = x.data || cfg; }
  pullUp($('#log'), async function () { if (busyR[room]) await peek(room, true); else await reloadChat(); });
  // 열어 둔 방: 알림이 안 와도 새 말을 받게. 대화 파일을 통째로 받지 않고 그 파일의 마지막 커밋만 가볍게 확인해서, 바뀌었을 때만 읽음
  var liveSha = {}, liveBusy = false;
  setInterval(async function () {
    var r = room;
    if (!ready || liveBusy || !r || (busyR[r] && !waitR[r]) || document.visibilityState !== 'visible' || !document.hasFocus() || !$('#vChat').getClientRects().length) return;        // 보고 있는 창 하나만 (창 여러 개가 한꺼번에 묻지 않게)
    liveBusy = true;
    try {
      var c = await Core.api('/commits?path=' + encodeURIComponent(RP(r)) + '&per_page=1'), sha = c && c[0] && c[0].sha;
      if (sha && liveSha[r] !== sha) { liveSha[r] = sha; await peek(r, true); }
    } catch (e) {} finally { liveBusy = false; }
  }, 15000);
  pullRefresh($('#roomList'), pullRooms);
  pullRefresh($('#faceList'), pullRooms);
  pullRefresh($('#friendList'), async function () { await pullCfg(); try { await loadCy(); } catch (e) {} renderFriends(); });
  pullRefresh($('#letterList'), function () { return reloadRoom('main'); });
  pullRefresh($('#setBody'), async function () { if (!$('#saveBar').hidden) { toast('저장하지 않은 변경이 있습니다'); return; } await pullCfg(); renderSettings(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !ready) return;
    drainPush(); pullRead();
    if (!busyR[room]) reloadChat(); else peek(room, true);
    Object.keys(busyR).forEach(function (r) { if (busyR[r] && r !== room) peek(r, true); });
    if (room !== 'main' && !busyR.main && !letterBusy) reloadRoom('main');
    if (curTab === 'vRooms') { previewAt = 0; loadPreviews(); }
  });

  // ------------------------------------------------------------ 편지
  $('#bLetBack').onclick = function () {
    if (openDay) { openDay = null; renderLetters(); return; }
    if (letterFrom) go(letterFrom); else go(wide() || pcNarrow() ? 'vRooms' : 'vRooms');
  };
  function renderLetters() {
    if (openDay && ms().letters[openDay]) { renderLetter(openDay); return; }
    openDay = null; $('#vLetter > .top').hidden = false; $('#letterOne').hidden = true; var L = $('#letterList'); L.hidden = false;
    var today = letterDay(), days = Object.keys(ms().letters).sort().reverse();
    var h = '';
    h += '<div class="lhead"><button class="btn ' + (ms().letters[today] ? '' : 'pri ') + 'wide" type="button" id="bLetter"' + (letterBusy ? ' disabled' : '') + '>' + (letterBusy ? '편지 쓰는 중' : ms().letters[today] ? '오늘 편지 다시 받기' : '오늘 편지 받기') + '</button></div>';        // 오늘 편지가 있어도 늘 보임
    h += days.map(function (d) {
      var lt = ms().letters[d], rs = lt.replies || [], waiting = rs.length && rs[rs.length - 1].from === 'me';
      return '<button class="lrow" type="button" data-day="' + esc(d) + '"><b>' + dayLabel(d) + (waiting ? '<i class="dot"></i>' : '') + '</b><span>' + esc(String(lt.body || '').split('\n')[0]) + '</span></button>';
    }).join('');
    L.innerHTML = h;
  }
  $('#letterList').addEventListener('click', function (e) {
    if (e.target.closest('#bLetter')) {
      var d0 = letterDay(); if (!ms().letters[d0]) { makeLetter(d0, false); return; }
      editBox('다시 쓸 때 지침', '', true).then(async function (nt) {        // 오늘 편지가 이미 있으면 다시 쓰기 (지침은 비워도 됨)
        if (nt == null) return;
        try { if (nt.trim()) await Core.modifyJSON(CHAT, EMPTY(), function (d) { norm(d); d.letter_note = { text: nt.trim().slice(0, 500), day: d0, at: new Date().toISOString() }; }, '편지 지침'); } catch (er) { fail(er); return; }
        makeLetter(d0, true);
      });
      return; }
    var r = e.target.closest('[data-day]'); if (r) { openDay = r.dataset.day; renderLetter(openDay); }
  });
  async function makeLetter(day, force) {
    if (letterBusy) return; letterBusy = true; renderLetters();
    var old = ms().updated_at, r;
    try { r = await Core.runAI('letter', Object.assign({ date: day }, force ? { force: 'true' } : {})); } catch (e) { r = 'failure'; fail(e); }
    if (r === 'success') { try { setStore('main', await Core.reloadUntilChanged(CHAT, EMPTY(), old)); } catch (e) { fail(e); } }
    else toast('편지를 못 받았습니다. GitHub → Actions → ai 기록을 확인해 주세요');
    letterBusy = false; renderLetters(); renderChat();
  }
  function renderLetter(day) {
    var lt = ms().letters[day]; if (!lt) { openDay = null; renderLetters(); return; }
    $('#letterList').hidden = true; var O = $('#letterOne'); O.hidden = false; $('#vLetter > .top').hidden = true;      // 위 메뉴 두 줄 안 되게 (편지 안에서는 편지 머리만)
    var rs = lt.replies || [], aiN = rs.filter(function (x) { return x.from === 'ai'; }).length;
    var max = +C('max_letter_replies'), waiting = rs.length && rs[rs.length - 1].from === 'me';
    var h = '<header class="top" style="position:sticky;top:0;z-index:1"><button class="ic back" type="button" id="lBack" aria-label="목록"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><b class="ttl"></b><button class="ic" type="button" id="lMenu" aria-label="더보기"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg></button></header>';
    h += '<div class="paper"><span class="date">' + dayLabel(day) + '</span>' + esc(lt.body) + '</div>';
    h += '<div class="thread">' + rs.map(function (x) { return '<div class="rp ' + (x.from === 'me' ? 'me' : 'ai') + '">' + esc(x.text) + '<small>' + timeLabel(x.at) + '</small></div>'; }).join('')
      + (letterBusy ? '<div class="rp ai">답글 쓰는 중</div>' : '') + '</div>';
    if (aiN >= max) h += '<div class="endline">답글은 여기까지</div>';
    else h += '<form class="rbox" id="rForm"><textarea rows="1" aria-label="답장"' + (letterBusy ? ' disabled' : '') + '></textarea><button class="send" type="submit" aria-label="보내기"' + (letterBusy ? ' disabled' : '') + '><svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></form>';
    O.innerHTML = h; $('.ttl', O).textContent = '편지';
    $('#lBack').onclick = function () { openDay = null; $('#vLetter > .top').hidden = false; renderLetters(); };
    $('#lMenu').onclick = function () {
      menu([
        { label: '다시 쓰기', run: async function () {        // 지침을 적으면 이번 편지에만 반영
          var nt = await editBox('다시 쓸 때 지침', '', true); if (nt == null) return;
          try { if (nt.trim()) await Core.modifyJSON(CHAT, EMPTY(), function (d) { norm(d); d.letter_note = { text: nt.trim().slice(0, 500), day: day, at: new Date().toISOString() }; }, '편지 지침'); } catch (e) { fail(e); return; }
          makeLetter(day, true);
        } },
        { label: '복사', run: function () { navigator.clipboard.writeText(lt.body).then(function () { toast('복사했습니다'); }, function () {}); } },
        { label: '삭제', del: true, run: async function () {
          if (!(await ask('이 편지를 지우시겠습니까?', '', '삭제', true))) return;
          delete ms().letters[day]; openDay = null; renderLetters();
          Core.modifyJSON(CHAT, EMPTY(), function (d) { norm(d); delete d.letters[day]; }, '편지 삭제').catch(function (e) { fail(e); reloadRoom('main'); });
        } }
      ]);
    };
    var f = $('#rForm');
    if (f) {
      var ta = $('textarea', f); ta.oninput = function () { grow(ta, 160); };
      f.onsubmit = async function (e) {
        e.preventDefault(); var v = ta.value.trim(); if (!v || letterBusy) return;
        var item = { id: uid('r'), from: 'me', text: v, at: stamp() };
        (lt.replies = lt.replies || []).push(item); letterBusy = true; renderLetter(day);
        try {
          await Core.modifyJSON(CHAT, EMPTY(), function (d) { norm(d); var x = d.letters[day]; if (x) { x.replies = x.replies || []; if (!x.replies.some(function (y) { return y.id === item.id; })) x.replies.push(item); } }, '편지 답장');
        } catch (err) { lt.replies = lt.replies.filter(function (y) { return y.id !== item.id; }); letterBusy = false; renderLetter(day); fail(err); return; }
        var old = ms().updated_at, r;
        try { r = await Core.runAI('reply', { date: day }); } catch (err) { r = 'failure'; fail(err); }
        if (r === 'success') { try { setStore('main', await Core.reloadUntilChanged(CHAT, EMPTY(), old)); } catch (err) { fail(err); } }
        else toast('답글을 못 받았습니다. GitHub → Actions → ai 기록을 확인해 주세요');
        letterBusy = false; renderLetters();
      };
    }
  }

  // ------------------------------------------------------------ 설정
  var dirty = false, draft = null, baseN = null;
  var FIELDS = [
    { k: 'prompt.character', t: '캐릭터 프롬프트', d: '성격·관계·말투·배경 전부', big: true },
    { k: 'prompt.user', t: '나에 대해', d: 'AI가 알아야 할 내 정보' },
    { k: 'prompt.examples', t: '말투 예시' },
    { k: 'prompt.rules', t: '절대 규칙' },
    { k: 'prompt.chat', t: '메시지 쓰는 법', ph: PH.chat },
    { k: 'prompt.letter', t: '편지 쓰는 법', ph: PH.letter },
    { k: 'prompt.reply', t: '답글 쓰는 법', ph: PH.reply },
    { k: 'prompt.face_base', t: '현실방 기본 문체 지침', d: '모든 캐릭터 현실방에 공통으로. 캐릭터별 지침은 프로필 편집에서 따로' },
    { k: 'prompt.memory', t: '대화 요약 규칙', d: '기억 정리할 때 쓰는 규칙. 비우면 기본 규칙' },
    { k: 'prompt.photo', t: '사진 규칙', d: "사진을 아예 안 보내게 하려면 '사진은 보내지 마.'", ph: PH.photo }
  ];
  function get(o, k) { return k.split('.').reduce(function (a, p) { return a == null ? undefined : a[p]; }, o); }
  function set(o, k, v) { var ps = k.split('.'), last = ps.pop(); ps.forEach(function (p) { if (!o[p] || typeof o[p] !== 'object') o[p] = {}; o = o[p]; }); o[last] = v; }
  var AI_MODELS = [['claude-fable-5-2', 'Fable 5.2'], ['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-haiku-5-5', 'Haiku 5.5'],
    ['claude-fable-5-1', 'Fable 5.1'], ['claude-fable-5', 'Fable 5'], ['claude-opus-5', 'Opus 5'], ['claude-sonnet-5', 'Sonnet 5'],
    ['claude-opus-4-8', 'Opus 4.8'], ['claude-opus-4-7', 'Opus 4.7'], ['claude-opus-4-6', 'Opus 4.6'], ['claude-sonnet-4-6', 'Sonnet 4.6'],
    ['claude-opus-4-5', 'Opus 4.5'], ['claude-sonnet-4-5', 'Sonnet 4.5'], ['claude-haiku-4-5', 'Haiku 4.5'], ['claude-opus-4-1', 'Opus 4.1']];
  function mSel(k, label, def) {          // 모델은 이름 쓰는 대신 골라서
    var cur = (get(draft, k) || [])[0] || def, list = AI_MODELS.slice();
    if (!list.some(function (o) { return o[0] === cur; })) list.unshift([cur, cur]);
    return '<div class="fld"><label for="f-' + k + '">' + label + '</label><select id="f-' + k + '" data-k="' + k + '" data-lines="1">'
      + list.map(function (o, i) { return (i === 0 ? '<optgroup label="최신">' : i === 4 ? '</optgroup><optgroup label="이전">' : '') + '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + (o[0] === def ? ' (기본)' : '') + '</option>'; }).join('') + '</optgroup></select></div>';
  }
  function fld(k, label, opt) {
    opt = opt || {};
    var v = get(draft, k);
    if (opt.lines) v = (v || []).join('\n');
    if (opt.num) return '<div class="fld"><label for="f-' + k + '">' + label + '</label><input id="f-' + k + '" data-k="' + k + '" data-num="1" type="number" inputmode="decimal" step="' + (opt.step || 1) + '" min="' + opt.min + '" max="' + opt.max + '" value="' + esc(v === undefined ? DEF[k] : v) + '"></div>';
    if (opt.area) return '<div class="fld"><label for="f-' + k + '">' + label + '<small data-cnt="' + k + '"></small></label>' + (opt.d ? '<p>' + esc(opt.d) + '</p>' : '') + '<textarea id="f-' + k + '" data-k="' + k + '"' + (opt.lines ? ' data-lines="1"' : '') + (opt.big ? ' class="big"' : '') + ' placeholder="' + esc(opt.ph || '') + '">' + esc(v || '') + '</textarea></div>';
    return '<div class="fld"><label for="f-' + k + '">' + label + '</label><input id="f-' + k + '" data-k="' + k + '" value="' + esc(v == null ? '' : v) + '" placeholder="' + esc(opt.ph || '') + '"></div>';
  }
  // 그림체 여러 개: cfg.nai_styles = [{ id, n(이름), t(태그) }], 기본 그림체는 cfg.nai_style 그대로
  function stOpts(list, cur, first) {
    return (first ? [['', first], ['base', '기본']] : [['', '기본']]).concat((list || []).map(function (x) { return [x.id, x.n || '이름 없음']; })).concat([['*', '섞어 쓰기']])
      .map(function (o) { return '<option value="' + esc(o[0]) + '"' + ((cur || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }
  function stRows() {
    return (draft.nai_styles || []).map(function (x) { return '<div class="fld strow" data-st="' + esc(x.id) + '"><div class="sthd"><input data-stn maxlength="20" placeholder="그림체 이름" aria-label="그림체 이름" value="' + esc(x.n || '') + '"><button class="btn del" type="button" data-stdel>삭제</button></div><textarea data-stt placeholder="artist:..." aria-label="그림체 태그">' + esc(x.t || '') + '</textarea></div>'; }).join('');
  }
  function stSync(redraw) {
    if (redraw) { $('#stList').innerHTML = stRows(); $('#stList').querySelectorAll('textarea').forEach(function (t) { grow(t); }); }
    $('#f-nai_pick').innerHTML = stOpts(draft.nai_styles, draft.nai_pick);
    dirty = JSON.stringify(draft) !== JSON.stringify(baseN || {}); $('#saveBar').hidden = !dirty;
  }
  function pkIds() { return byName(friendIds().filter(function (k) { return k !== 'main'; })); }
  function pkSum() { var hd = cfg.friend_hide || {}, all = pkIds(), on = all.filter(function (k) { return !hd[k]; }); return on.length === all.length ? '모두' : on.length === 0 ? pname('main') + '만' : pname('main') + ' 외 ' + on.length + '명'; }
  function pkBox() {          // 대화할 캐릭터 고르기 (흐리게 = 숨김)
    var hd = Object.assign({}, cfg.friend_hide), ids = pkIds();
    layer.className = 'layer mid';
    layer.innerHTML = '<div class="box pkbox"><div class="pkhd"><h3>대화할 캐릭터</h3><button type="button" id="pkAll"></button></div><div class="pkrow">' + ids.map(function (k) { return '<button type="button" class="pk1" data-hide="' + esc(k) + '"><span class="av" data-hpid="' + esc(k) + '"></span><span class="pkn">' + esc(pname(k)) + '</span></button>'; }).join('') + '</div><div class="acts"><button class="btn" type="button" id="pkNo">취소</button><button class="btn pri" type="button" id="pkOk">저장</button></div></div>';
    layer.hidden = false;
    layer.querySelectorAll('[data-hpid]').forEach(function (el) { avatarHTML(el, el.dataset.hpid); });
    var any = function () { return ids.some(function (k) { return !hd[k]; }); };
    var draw = function () { layer.querySelectorAll('[data-hide]').forEach(function (b) { b.setAttribute('aria-pressed', String(!hd[b.dataset.hide])); }); $('#pkAll').textContent = any() ? '모두 끄기' : '모두 켜기'; };
    layer.querySelectorAll('[data-hide]').forEach(function (b) { b.onclick = function () { var k = b.dataset.hide; if (hd[k]) delete hd[k]; else hd[k] = true; haptic(); draw(); }; });
    $('#pkAll').onclick = function () { var off = any(); ids.forEach(function (k) { if (off) hd[k] = true; else delete hd[k]; }); haptic(); draw(); };
    $('#pkNo').onclick = closeLayer;
    $('#pkOk').onclick = async function () {
      this.disabled = true;
      try {
        cfg = await Core.modifyJSON(CFG, {}, function (d) { d.friend_hide = hd; return d; }, '대화할 캐릭터');
        [draft, baseN].forEach(function (x) { if (x) x.friend_hide = JSON.parse(JSON.stringify(hd)); });
        closeLayer(); $('#pkSum').textContent = pkSum(); renderFriends(); renderRooms(); toast('저장했습니다');
      } catch (er) { this.disabled = false; fail(er); }
    };
    draw();
  }
  var curSec = '', secTitles = {};
  function secOpen(key, title) { secTitles[key] = title; return '<details class="sec" data-s="' + key + '" open' + (curSec === key ? '' : ' hidden') + '><summary>' + esc(title) + '</summary>'; }
  var ICON = {
    usage: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    nai: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M3.5 15.5l4.5-4.5 4 4 2.5-2.5 6 3.5"/><circle cx="15.5" cy="9" r="1.5"/>',
    profile: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
    look: '<path d="M12 3.8a8.2 8.2 0 1 0 0 16.4c1.2 0 1.8-.9 1.4-1.9-.5-1.2.3-2.5 1.6-2.5h2.2a3 3 0 0 0 3-3c0-5-3.7-9-8.2-9z"/><circle cx="7.8" cy="11.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="10.4" cy="7.6" r="1.1" fill="currentColor" stroke="none"/><circle cx="14.8" cy="7.8" r="1.1" fill="currentColor" stroke="none"/>',
    group: '<path d="M3.5 6.5A2 2 0 0 1 5.5 4.5h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3H5.5a2 2 0 0 1-2-2z"/><path d="M18.5 9.5h.5a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2v2.5l-3-2.5h-4a2 2 0 0 1-2-2"/>',
    ai: '<path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18.5l-1.8-5.9L4.5 10.8 10.2 9z"/><path d="M18.5 16.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
    memory: '<path d="M7 3.5h10a1 1 0 0 1 1 1v16l-6-3.8-6 3.8v-16a1 1 0 0 1 1-1z"/>',
    prompt: '<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 11h7M9 14.5h7M9 18h4"/>',
    archive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1"/><path d="M5 9v9.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/>',
    letter: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
    device: '<rect x="6.5" y="3" width="11" height="18" rx="2.8"/><path d="M10.8 6h2.4"/>',
    cal: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    call: '<path d="M5 4.5h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/>'
  };
  function homeHTML() {
    var items = [['look', '화면', 'icon'], ['prompt', '대화 규칙', 'icon']];
    items = items.concat([['group', '단톡방', 'icon'], ['ai', 'AI', 'icon'], ['memory', '기억', 'icon'], ['nai', '그림', 'icon'], ['usage', '사용량', 'icon'], ['archive', '보관함', 'icon'], ['letter', '편지', 'icon'], ['cal', '캘린더', 'icon'], ['call', '통화', 'icon'], ['device', '이 기기', 'icon']]);
    return '<div class="shome"' + (curSec ? ' hidden' : '') + '><div class="me"><div class="av big" id="meAv"></div><div><b></b><span>' + esc(Core.repo()) + '</span></div></div><div class="sgrid">'
      + items.map(function (it) {
        var ic = it[2] === 'icon' ? '<svg viewBox="0 0 24 24">' + ICON[it[0]] + '</svg>' : '<div class="av" data-pf="' + esc(it[2]) + '"></div>';
        return '<button type="button" class="gi" data-sec="' + esc(it[0]) + '"><span class="gic">' + ic + '</span><span class="gl"></span></button>';
      }).join('') + '</div></div>';
  }
  // 토큰 사용량 (가격: 100만 토큰당 달러 · 입력, 출력, 캐시 읽기, 캐시 쓰기)
  var PRICE = [[/fable-5-2/, [8, 40, 0.2, 10]], [/fable-5-1/, [10, 50, 0.25, 12.5]], [/fable/, [10, 50, 1, 12.5]], [/opus-5-[56]/, [4, 20, 0.2, 5]], [/opus-4-1/, [15, 75, 1.5, 18.75]], [/opus/, [5, 25, 0.5, 6.25]],
    [/sonnet-5-[56]/, [2, 10, 0.1, 2.5]], [/sonnet-5/, [2, 10, 0.2, 2.5]], [/sonnet/, [3, 15, 0.3, 3.75]], [/haiku-5-5/, [0.1, 0.5, 0.01, 0.125]], [/haiku/, [1, 5, 0.1, 1.25]]];
  function priceOf(model) { var k = PRICE.find(function (x) { return x[0].test(String(model)); }); return k ? k[1] : [4, 20, 0.2, 5]; }
  function costOf(model, u) { var p = priceOf(model); return ((u.in || 0) * p[0] + (u.out || 0) * p[1] + (u.cr || 0) * p[2] + (u.cw || 0) * p[3]) / 1e6; }
  function nTok(n) { n = +n || 0; return n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n); }
  async function renderUsage() {
    var box = $('#useBox'); if (!box) return;
    var d; try { d = (await Core.readJSON('data/usage.json', {})).data || {}; } catch (e) { box.innerHTML = '<p class="note pad">못 불러왔습니다</p>'; return; }
    var mo = new Date(), key = mo.getFullYear() + '-' + String(mo.getMonth() + 1).padStart(2, '0');
    var cur = (d.months || {})[key] || {}, tin = 0, tout = 0, tc = 0, n = 0, rows = '';
    Object.keys(cur).forEach(function (m) {
      var u = cur[m], c = costOf(m, u), inn = (u.in || 0) + (u.cr || 0) + (u.cw || 0);
      tin += inn; tout += u.out || 0; tc += c; n += u.n || 0;
      rows += '<div class="urow"><b>' + esc(m.replace(/^claude-/, '')) + '</b><span>' + (u.n || 0) + '번 · 입력 ' + nTok(inn) + ' · 출력 ' + nTok(u.out) + '</span><em>$' + c.toFixed(2) + '</em></div>';
    });
    var pct = Math.min(100, tc);
    var h = '<div class="ubig"><small>' + (mo.getMonth() + 1) + '월</small><b>$' + tc.toFixed(2) + '</b><span>입력 ' + nTok(tin) + ' · 출력 ' + nTok(tout) + ' · ' + n + '번</span>'
      + '<div class="ubar"><i style="width:' + pct + '%"></i></div><small>월 $100 중 ' + pct.toFixed(1) + '%</small></div>';
    if (rows) h += '<div class="ucard">' + rows + '</div>';
    var rec = (d.recent || []).slice(-20).reverse();
    if (rec.length) h += '<div class="fld"><label>최근</label></div><div class="ucard">' + rec.map(function (r) {
      var nm = r.room === 'main' || !r.room ? pname('main') : roomInfo(r.room).name;
      var md = { chat: '답장', letter: '편지', reply: '답글', memory: '기억', first: '선톡', suggest: '자동 답변', face: '현실', face_suggest: '현실 자동 답변', apply: '정리' }[r.mode] || r.mode;
      return '<div class="urow"><b>' + esc(nm) + ' · ' + esc(md) + '</b><span>' + esc((+r.at.slice(5, 7)) + '/' + (+r.at.slice(8, 10)) + ' ' + timeLabel(r.at)) + ' · ' + nTok(r.in) + ' / ' + nTok(r.out) + '</span><em>$' + costOf(r.model, { in: r.in, out: r.out }).toFixed(3) + '</em></div>';
    }).join('') + '</div>';
    if (!rec.length && !rows) h = '<p class="note pad">아직 기록이 없습니다</p>';
    box.innerHTML = h;
  }
  function showSec(key) {
    curSec = key; if (key === 'usage') renderUsage();
    var B = $('#setBody');
    B.querySelector('.shome').hidden = !!key;
    B.querySelectorAll('details.sec').forEach(function (d) { d.hidden = d.dataset.s !== key; if (!d.hidden) d.querySelectorAll('textarea').forEach(function (t) { grow(t); }); });
    $('#setTitle').textContent = key ? (secTitles[key] || '설정') : '설정';
    $('#setBack').hidden = !key; B.scrollTop = 0;
  }
  function renderSettings() {
    draft = JSON.parse(JSON.stringify(cfg || {})); dirty = false; $('#saveBar').hidden = true;
    var h = '';
    if (!draft.rooms || !draft.rooms.length) draft.rooms = JSON.parse(JSON.stringify(ROOMS_DEF));
    draft.people = draft.people || {};
    Object.keys(PEOPLE_DEF).forEach(function (k) { draft.people[k] = draft.people[k] || {}; if (!draft.people[k].ai_name) draft.people[k].ai_name = PEOPLE_DEF[k]; });
    var cfgN = JSON.parse(JSON.stringify(draft)); baseN = cfgN;
    var hh = homeHTML();
    // 기본(AI 이름·프사·내 이름)은 프로필 편집에서. 시간대는 AI 칸으로
    var md = mode();
    var uz = +localStorage.getItem('cherry_uiz') || (PC ? .8 : 1), bf = +localStorage.getItem('cherry_bfs') || (PC ? 17.5 : 15.5);
    h += secOpen('look', '화면')
      + (PC ? '<div class="fld"><label>전체 크기</label></div><div class="szrow"><input type="range" id="szUi" min="60" max="120" step="2" value="' + Math.round(uz * 100) + '"><output id="szUiV">' + Math.round(uz * 100) + '%</output></div>' : '')
      + '<div class="fld"><label for="fontApp">글씨체</label><select id="fontApp">' + FONTS.map(function (f) { return '<option value="' + esc(f[0]) + '"' + (f[0] === curFont('app') ? ' selected' : '') + '>' + esc(f[1]) + '</option>'; }).join('') + '</select></div>'
      + '<div class="fld"><label for="fontNovel">현실방 글씨체</label><select id="fontNovel">' + FONTS.map(function (f) { return '<option value="' + esc(f[0]) + '"' + (f[0] === curFont('novel') ? ' selected' : '') + '>' + esc(f[1]) + '</option>'; }).join('') + '</select></div>'
      + '<div class="fld"><label for="selC">드래그 색</label><div class="selrow"><input type="color" id="selC" value="' + (nvGet('sel') || selDef()) + '"><button type="button" id="selR">기본</button></div></div>'
      + '<div class="fld"><label>글씨 크기</label></div><div class="szrow"><input type="range" id="szFs" min="12" max="24" step="0.5" value="' + bf + '"><output id="szFsV">' + bf + '</output></div>'
      + '<div class="fld"><label>테마</label></div><div class="palrow" id="palRow">' + PALS.map(function (p) { return '<button type="button" data-pal="' + p[0] + '" aria-pressed="' + (pal() === p[0]) + '"><i><b style="background:' + p[2] + '"></b><b style="background:' + p[3] + '"></b><b style="background:' + p[4] + '"></b></i>' + p[1] + '</button>'; }).join('') + '</div>'
      + '<div class="fld"><label>모드</label></div><div class="seg3" id="modeSeg">'
      + [['auto', '자동'], ['light', '라이트'], ['dark', '다크']].map(function (o) { return '<button type="button" data-mode="' + o[0] + '" aria-pressed="' + (md === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>'
      + '<div class="fld"><label>카톡 테마</label></div><div class="ktrow" id="ktInfo"></div>'
      + '<div class="btns"><button class="btn" type="button" id="ktPick">.ktheme 불러오기</button><button class="btn del" type="button" id="ktDel"' + (ktData ? '' : ' hidden') + '>테마 끄기</button><input type="file" id="ktIn" hidden></div>'
      + (ktData ? '<label class="sw">이 기기에서만 테마 안 쓰기<input type="checkbox" id="ktHere"' + (ktLocalOff() ? ' checked' : '') + '></label>' : '') + '</details>';
    h += secOpen('prompt', '대화 규칙') + '<p class="note pad">캐릭터 프롬프트는 친구 탭에서 · {ai} {user}는 이름으로 바뀜</p>' + FIELDS.filter(function (f) { return ['prompt.character', 'prompt.examples', 'prompt.rules', 'prompt.user'].indexOf(f.k) < 0; }).map(function (f) { return fld(f.k, f.t, { area: 1, d: f.d, ph: f.ph, big: f.big }); }).join('') + fld('world_2004', '세계관 (2004)', { area: 1, big: 1 }) + fld('world_now', '세계관 (현대)', { area: 1, big: 1 }) + '</details>';
    h += secOpen('group', '단톡방') + draft.rooms.map(function (g, i) {
      return fld('rooms.' + i + '.name', g.members.map(function (m) { return m === 'main' ? (draft.ai_name || '메인') : ((draft.people[m] || {}).ai_name || m); }).join('·') + ' 방 이름');
    }).join('') + fld('prompt.group', '단톡 쓰는 법', { area: 1, ph: GROUP_PH }) + '</details>';
    h += secOpen('ai', 'AI') + fld('timezone', '시간대', { ph: DEF.timezone })
      + mSel('models.main', '편지용 모델', 'claude-opus-5-5')
      + mSel('models.light', '메시지용 모델', 'claude-sonnet-5-5')
      + '<div class="two">' + fld('temperature', '창의성 (0~1)', { num: 1, step: 0.05, min: 0, max: 1 }) + fld('max_bubbles', '말풍선 최대', { num: 1, min: 1, max: 8 }) + '</div>'
      + '<label class="sw">말풍선 하나에 한 문장씩<input type="checkbox" data-k="one_sentence"' + (draft.one_sentence ? ' checked' : '') + '></label>'
      + '<div class="fld"><label for="f-reply_delay">답장 속도</label><select id="f-reply_delay" data-k="reply_delay">'
      + [['', '바로'], ['some', '조금 있다가 (15초~1분 반)'], ['random', '들쭉날쭉 (바로~7분)']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.reply_delay || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="fld"><label for="f-first_msg">선톡</label><select id="f-first_msg" data-k="first_msg">'
      + [['', '안 받기'], ['some', '가끔 (하루 두 번까지)'], ['often', '자주 (하루 네 번까지)']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.first_msg || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="two">' + fld('quiet_from', '선톡 안 받는 시간 (시작)', { num: 1, min: 0, max: 23, ph: '1' }) + fld('quiet_to', '끝', { num: 1, min: 0, max: 23, ph: '9' }) + '</div>'
      + '<label class="sw">띄어쓰기 대충 (카톡처럼)<input type="checkbox" data-k="loose_space"' + (draft.loose_space !== false ? ' checked' : '') + '></label>'
      + '<label class="sw">캐릭터가 상메 바꾸기<input type="checkbox" data-k="ai_status"' + (draft.ai_status !== false ? ' checked' : '') + '></label>'
      + '<label class="sw">캐릭터도 이모지 반응<input type="checkbox" data-k="ai_react"' + (draft.ai_react !== false ? ' checked' : '') + '></label>'
      + '<label class="sw">가끔 읽씹<input type="checkbox" data-k="allow_ignore"' + (draft.allow_ignore ? ' checked' : '') + '></label>'
      + '<label class="sw">현대 방 인터넷 검색<input type="checkbox" data-k="web_search"' + (draft.web_search ? ' checked' : '') + '></label>'
      + '<button type="button" class="sw pkopen" id="pkOpen">대화할 캐릭터<span id="pkSum">' + esc(pkSum()) + '</span></button>'
      + fld('ig_space', '친구 홈피 공유 암호', {})
      + '<div class="fld"><label for="f-call_first">먼저 거는 전화</label><select id="f-call_first" data-k="call_first">' + [['', '가끔'], ['often', '자주'], ['off', '안 걺']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.call_first || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="fld"><label for="f-cy_freq">미니홈피 캐릭터 글</label><select id="f-cy_freq" data-k="cy_freq">' + [['', '성격대로'], ['often', '자주'], ['daily', '하루 한 번쯤'], ['rare', '이틀에 한 번쯤'], ['off', '안 올림']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.cy_freq || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="fld"><label for="f-ig_now">인스타(현재) 캐릭터 글</label><select id="f-ig_now" data-k="ig_now">' + [['', '하루 한 번쯤'], ['often', '자주'], ['off', '안 올림']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.ig_now || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="fld"><label for="f-cy_year">홈피 날짜</label><select id="f-cy_year" data-k="cy_year">' + [['', '2004년'], ['now', '지금']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.cy_year || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="two">' + fld('max_chat_replies_per_day', '하루 답장 한도', { num: 1, min: 1, max: 999 }) + fld('max_letter_replies', '편지 답글 한도', { num: 1, min: 0, max: 50 }) + '</div>'
      + fld('memory_every', '기억 정리 주기 (메시지)', { num: 1, min: 5, max: 500 })
      + '<div class="two">' + fld('history', '읽을 대화 (개)', { num: 1, min: 4, max: 200 }) + fld('history_days', '읽을 대화 (일)', { num: 1, step: 0.5, min: 0.5, max: 60 }) + '</div></details>';
    h += secOpen('memory', '기억') + '<select class="memsel" id="memRoom">' + roomList().filter(function (x) { return x.id === 'main' || x.id === memRoom || listed(x); }).map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === memRoom ? ' selected' : '') + '>' + esc(x.name + (x.era === 'now' && !arkWho(x.id).world ? ' · 현대' : '') + (x.face ? ' · 현실' : '')) + '</option>'; }).join('') + '</select>'
      + '<div class="fld"><label for="memTa">지금 기억<small id="memLeft"></small></label><textarea id="memTa"></textarea></div>'
      + '<div class="btns"><button class="btn" type="button" id="memSave" disabled>기억 저장</button><button class="btn" type="button" id="memRun">지금 다시 정리</button></div><div id="memLog"></div>'
      + '<div class="fld dlyhd"><label>하루 결산</label></div><div class="btns"><button class="btn" type="button" id="dlyRun">어제 결산 다시 만들기</button><button class="btn" type="button" id="dlyCopy">최근 7일 복사</button></div><div id="dlyList"></div></details>';
    var NAI_NEG_DEF = 'nsfw, nude, lowres, bad anatomy, bad hands, missing fingers, extra digits, fewer digits, text, logo, signature, watermark, username, error, cropped, worst quality, low quality, jpeg artifacts, blurry';
    h += secOpen('nai', '그림 (NovelAI)')
      + '<label class="sw">사진을 그림으로 그리기<input type="checkbox" data-k="nai_on"' + (draft.nai_on ? ' checked' : '') + '></label>'
      + fld('nai_style', '기본 그림체 태그', { area: 1, ph: 'artist:..., year 2005, ...' })
      + '<div id="stList">' + stRows() + '</div><div class="btns"><button class="btn" type="button" id="stAdd">그림체 추가</button></div>'
      + '<div class="fld"><label for="f-nai_pick">쓸 그림체</label><select id="f-nai_pick" data-k="nai_pick">' + stOpts(draft.nai_styles, draft.nai_pick) + '</select></div>'
      + fld('nai_neg', '네거티브', { area: 1, ph: NAI_NEG_DEF })
      + '<div class="fld"><label for="f-nai_model">모델</label><select id="f-nai_model" data-k="nai_model">'
      + [['nai-diffusion-5-full', 'V5 Full'], ['nai-diffusion-5-curated', 'V5 Curated'], ['nai-diffusion-4-5-full', 'V4.5 Full'], ['nai-diffusion-4-5-curated', 'V4.5 Curated']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.nai_model || 'nai-diffusion-5-full') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="fld"><label for="f-nai_sampler">샘플러</label><select id="f-nai_sampler" data-k="nai_sampler">'
      + [['k_euler_ancestral', 'Euler Ancestral'], ['k_euler', 'Euler'], ['k_dpmpp_2s_ancestral', 'DPM++ 2S Ancestral'], ['k_dpmpp_2m_sde', 'DPM++ 2M SDE'], ['k_dpmpp_2m', 'DPM++ 2M'], ['k_dpmpp_sde', 'DPM++ SDE']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.nai_sampler || 'k_euler_ancestral') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '<div class="two">' + fld('nai_steps', '스텝', { num: 1, min: 1, max: 50 }) + fld('nai_scale', '가이던스', { num: 1, step: 0.1, min: 0, max: 10 }) + '</div>'
      + '<div class="two">' + fld('nai_rescale', '리스케일', { num: 1, step: 0.02, min: 0, max: 1 }) + fld('nai_seed', '시드 (0이면 랜덤)', { num: 1, min: 0, max: 4294967295 }) + '</div>'
      + '<div class="fld"><label for="f-nai_size">크기 (사람 나올 때)</label><select id="f-nai_size" data-k="nai_size">'
      + [['832x1216', '세로 832×1216'], ['1024x1024', '정사각 1024×1024'], ['1216x832', '가로 1216×832']].map(function (o) { return '<option value="' + o[0] + '"' + ((draft.nai_size || '832x1216') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>'
      + '</details>';
    h += secOpen('usage', '사용량') + '<div id="useBox"><p class="note pad">불러오는 중</p></div></details>';
    h += secOpen('archive', '보관함') + '<div class="btns"><button class="btn" type="button" id="arcBtn">지난달 대화 보기</button></div></details>';
    h += secOpen('device', '이 기기') + '<div class="fld"><label>알림</label><p id="pushNote"></p></div><div class="btns"><button class="btn pri" type="button" id="pushOn">알림 켜기</button></div>' + '<div class="kv">저장소 ' + esc(Core.repo()) + ' · <a href="https://github.com/' + esc(Core.repo()) + '/actions" target="_blank" rel="noopener">Actions 기록</a></div>'
      + '<div class="btns"><button class="btn" type="button" id="tokChange">토큰 바꾸기</button><button class="btn del" type="button" id="tokDel">토큰 지우기</button></div>'
      + '<div class="fld"><label>열쇠</label><code class="key" id="keyView">••••••••••••</code></div>'
      + '<div class="btns"><button class="btn" type="button" id="keyReveal">보기</button><button class="btn" type="button" id="keyCopy2">복사</button><button class="btn" type="button" id="keyChange">바꾸기</button></div></details>';
    h += '<div style="height:24px"></div>';
    var B = $('#setBody'); B.innerHTML = hh + h;
    var me = B.querySelector('.shome .me b'); me.textContent = draft.user_name || '나'; avatarHTML($('#meAv'), 'me');
    var labels = B.querySelectorAll('.gi');
    labels.forEach(function (b) { var k = b.dataset.sec; b.querySelector('.gl').textContent = ({ prompt: '대화 규칙', profile: '기본', look: '화면', group: '단톡방', ai: 'AI', memory: '기억', nai: '그림', usage: '사용량', archive: '보관함', letter: '편지', cal: '캘린더', call: '통화', device: '이 기기' })[k]; });
    $('#setTitle').textContent = curSec ? (secTitles[curSec] || '설정') : '설정'; $('#setBack').hidden = !curSec;
    B.querySelectorAll('[data-pf]').forEach(function (el) { avatarHTML(el, el.dataset.pf); });
    ktInfo(); pushInfo();
    B.querySelectorAll('textarea[data-k]').forEach(function (t) { grow(t); count(t); });
    fillMemory();
  }
  function count(t) { var c = $('[data-cnt="' + t.dataset.k + '"]'); if (c) c.textContent = t.value.length ? t.value.length.toLocaleString() + '자' : ''; }
  var memRoom = 'main';
  function mst() { return stores[memRoom] || EMPTY(); }
  function dayDots(d) { return d.replace(/-/g, '.'); }
  function fillDaily() {
    var L = $('#dlyList'); if (!L) return;
    var dl = mst().daily || {}, ks = Object.keys(dl).sort().reverse();
    L.innerHTML = ks.length ? ks.map(function (k) { return '<div class="dly"><div class="dlh"><b>' + dayDots(k) + '</b><button type="button" data-dcopy="' + k + '">복사</button><button type="button" data-dre="' + k + '">다시 만들기</button></div><div class="dlt">' + esc(dl[k]) + '</div></div>'; }).join('') : '<p class="note">아직 없습니다</p>';
  }
  async function runDaily(day, btn) {
    var mr = memRoom, old = mst().updated_at, r, lab = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '만드는 중'; }
    try { r = await Core.runAI('daily', { room: mr, date: day, force: true }); } catch (err) { r = 'failure'; fail(err); }
    if (r === 'success') { try { setStore(mr, await Core.reloadUntilChanged(RP(mr), EMPTY(), old)); } catch (err) { fail(err); } }
    else toast('결산을 못 만들었습니다');
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = lab; }
    fillDaily();
  }
  function fillMemory() {
    fillDaily();
    var ta = $('#memTa'); if (!ta) return;
    var mm = mst().memory || {};
    if (!ta.dataset.touched) { ta.value = mm.summary || ''; grow(ta); }
    var upto = mm.upto || '', n = mst().chat.filter(function (r) { return r.at > upto; }).length;
    $('#memLeft').textContent = '다음 정리까지 ' + Math.max(0, +C('memory_every') - n) + '개';
    var lg = (mst().memory_log || []).slice().reverse();
    $('#memLog').innerHTML = lg.length ? '<details><summary>지난 기억 ' + lg.length + '개</summary>' + lg.map(function (x) { return '<div class="mlog"><b>' + esc(String(x.at || '').slice(0, 10)) + '</b>\n' + esc(x.summary) + '</div>'; }).join('') + '</details>' : '';
  }
  var setBody = $('#setBody');
  setBody.addEventListener('toggle', function (e) {
    var d = e.target; if (!d.matches || !d.matches('details.sec')) return;
    if (d.open) d.querySelectorAll('textarea').forEach(function (t) { grow(t); });
  }, true);
  setBody.addEventListener('input', function (e) {
    var el = e.target;
    if (el.id === 'memTa') { el.dataset.touched = '1'; $('#memSave').disabled = false; grow(el); return; }
    var sr = el.closest('[data-st]');
    if (sr) { (draft.nai_styles || []).forEach(function (x) { if (x.id === sr.dataset.st) { if (el.hasAttribute('data-stn')) x.n = el.value; else x.t = el.value; } }); if (el.tagName === 'TEXTAREA') grow(el); stSync(); return; }
    if (!el.dataset.k) return;
    var v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.dataset.num) v = el.value === '' ? '' : +el.value;
    else if (el.dataset.lines) v = el.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    else v = el.value;
    set(draft, el.dataset.k, v);
    if (el.tagName === 'TEXTAREA') { grow(el); count(el); }
    dirty = JSON.stringify(draft) !== JSON.stringify(baseN || {}); $('#saveBar').hidden = !dirty;
  });
  var pickFor = 'main';
  setBody.addEventListener('click', async function (e) {
    var gi = e.target.closest('[data-sec]'); if (gi) { if (gi.dataset.sec === 'letter') { letterFrom = 'vSet'; go('vLetter'); return; } if (gi.dataset.sec === 'cal') { planAll(); return; } if (gi.dataset.sec === 'call') { callBack = 'vSet'; go('vCall'); try { renderCalls(); } catch (er) {} return; } showSec(gi.dataset.sec); return; }
    if (e.target.closest('#pkOpen')) { pkBox(); return; }
    if (e.target.closest('#stAdd')) { draft.nai_styles = (draft.nai_styles || []).concat([{ id: 's' + Date.now().toString(36), n: '', t: '' }]); stSync(true); var ns = $('#stList').lastElementChild; if (ns) ns.querySelector('input').focus(); return; }
    var sx = e.target.closest('[data-stdel]'); if (sx) { var sid = sx.closest('[data-st]').dataset.st; draft.nai_styles = draft.nai_styles.filter(function (x) { return x.id !== sid; }); if (draft.nai_pick === sid) draft.nai_pick = ''; stSync(true); return; }
    var pk = e.target.closest('[data-pick]'); if (pk) { pickFor = pk.dataset.pick; $('#pfIn').click(); return; }
    var pb = e.target.closest('#palRow [data-pal]'); if (pb) { setPal(pb.dataset.pal); document.querySelectorAll('#palRow button').forEach(function (b) { b.setAttribute('aria-pressed', b === pb); }); return; }
    var mb = e.target.closest('#modeSeg [data-mode]'); if (mb) { setMode(mb.dataset.mode); document.querySelectorAll('#modeSeg button').forEach(function (b) { b.setAttribute('aria-pressed', b === mb); }); return; }
    if (e.target.closest('#ktPick')) { $('#ktIn').click(); return; }
    if (e.target.closest('#ktDel')) {
      if (!(await ask('카톡 테마를 끄시겠습니까?', '기본 체리톡 색으로 돌아갑니다.', '끄기'))) return;
      ktheme = null; ktData = null; applyKT(); ktInfo(); if ($('#ktDel')) $('#ktDel').hidden = true;
      try { await Core.modifyJSON(THEME, {}, function () { return { off: true }; }, '테마 끄기'); toast('테마 껐습니다'); } catch (err) { fail(err); }
      return;
    }
    var id = e.target.closest('button') && e.target.closest('button').id;
    if (!id) return;
    else if (id === 'memSave') {
      var v = $('#memTa').value.trim();
      try {
        await Core.modifyJSON(RP(memRoom), EMPTY(), function (d) { norm(d); d.memory = Object.assign({}, d.memory, { summary: v, edited: true }); }, '기억 수정');
        if (stores[memRoom]) stores[memRoom].memory = Object.assign({}, stores[memRoom].memory, { summary: v, edited: true }); delete $('#memTa').dataset.touched; $('#memSave').disabled = true; toast('기억 저장했습니다');
      } catch (err) { fail(err); }
    }
    else if (id === 'dlyRun') { var y = new Date(Date.now() - 864e5 - 4 * 36e5), yd = y.getFullYear() + '-' + ('0' + (y.getMonth() + 1)).slice(-2) + '-' + ('0' + y.getDate()).slice(-2); runDaily(yd, $('#dlyRun')); }
    else if (id === 'dlyCopy') { var dl = mst().daily || {}, ks = Object.keys(dl).sort().slice(-7); if (!ks.length) { toast('아직 결산이 없습니다'); return; } navigator.clipboard.writeText(ks.map(function (k) { return dl[k]; }).join('\n\n')).then(function () { toast('최근 ' + ks.length + '일 복사했습니다'); }, function () { toast('복사를 못 했습니다'); }); }
    else if (id === 'memRun') {
      var b = $('#memRun'); b.disabled = true; b.textContent = '정리하는 중';
      var old = mst().updated_at, r, mr = memRoom;
      try { r = await Core.runAI('memory', { room: mr }); } catch (err) { r = 'failure'; fail(err); }
      if (r === 'success') { try { setStore(mr, await Core.reloadUntilChanged(RP(mr), EMPTY(), old)); var t = $('#memTa'); if (t) delete t.dataset.touched; } catch (err) { fail(err); } }
      else toast('정리를 못 했습니다. GitHub → Actions → ai 기록을 확인해 주세요');
      if ($('#memRun')) { $('#memRun').disabled = false; $('#memRun').textContent = '지금 다시 정리'; }
      fillMemory();
    }
    else if (id === 'arcBtn') openArchive();
    else if (id === 'pushOn') enablePush();
    else if (id === 'tokChange') { var v2 = await editLine('새 GitHub 토큰', ''); if (v2 && v2.trim()) { Core.token(v2.trim()); try { await Core.api(''); toast('바꿨습니다'); } catch (err) { fail(err); } } }
    else if (id === 'tokDel') { if (await ask('이 기기에서 토큰을 지우시겠습니까?', '다시 쓰려면 토큰을 새로 넣어야 합니다.', '지우기', true)) { Core.token(''); showSetup(); } }
    else if (id === 'keyReveal') { var kv = $('#keyView'); kv.textContent = kv.textContent.indexOf('•') === 0 ? Core.keyText() : '••••••••••••'; }
    else if (id === 'keyCopy2') navigator.clipboard.writeText(Core.keyText()).then(function () { toast('복사했습니다'); }, function () { toast('복사를 못 했습니다'); });
    else if (id === 'keyChange') {
      var nk = await editLine('열쇠 바꾸기', ''); if (!nk || !nk.trim()) return;
      var oldK = Core.keyText(); Core.keyText(nk.trim());
      try { await Core.readJSON(CFG, {}); toast('바꿨습니다'); } catch (err) { Core.keyText(oldK); toast('열쇠가 맞지 않습니다'); }
    }
  });
  $('#setBody').addEventListener('click', async function (e) {
    var dc = e.target.closest('[data-dcopy]'); if (dc) { navigator.clipboard.writeText((mst().daily || {})[dc.dataset.dcopy] || '').then(function () { toast('복사했습니다'); }, function () { toast('복사를 못 했습니다'); }); return; }
    var dr = e.target.closest('[data-dre]'); if (dr) { runDaily(dr.dataset.dre, dr); return; }
    if (e.target.id === 'selR') { nvSet('sel', ''); var ci = $('#selC'); if (ci) ci.value = selDef(); return; }
  });
  $('#setBody').addEventListener('input', function (e) {
    if (e.target.id === 'szUi') { var z = +e.target.value / 100; localStorage.setItem('cherry_uiz', z); $('#szUiV').textContent = e.target.value + '%'; applySize(); }
    if (e.target.id === 'selC') { nvSet('sel', e.target.value); return; }
    if (e.target.id === 'szFs') { localStorage.setItem('cherry_bfs', e.target.value); $('#szFsV').textContent = e.target.value; applySize(); }
  });
  $('#setBody').addEventListener('change', async function (e) {
    if (e.target.id === 'memRoom') {
      memRoom = e.target.value; var t = $('#memTa'); if (t) delete t.dataset.touched; $('#memSave').disabled = true;
      if (!stores[memRoom]) { try { setStore(memRoom, (await Core.readJSON(RP(memRoom), EMPTY())).data); } catch (err) { fail(err); } }
      fillMemory(); return;
    }
    if (e.target.id === 'fontApp') { setFont('app', e.target.value); return; }
    if (e.target.id === 'fontNovel') { setFont('novel', e.target.value); return; }
    if (e.target.id === 'ktHere') { try { localStorage.setItem('cherry_kt_off', e.target.checked ? '1' : '0'); } catch (er) {} ktheme = e.target.checked ? null : ktData; applyKT(); ktInfo(); return; }
    if (e.target.id === 'ktIn') {
      var kf = e.target.files[0]; e.target.value = ''; if (!kf) return;
      toast('테마 읽는 중입니다');
      try {
        var t = await readKTheme(kf);
        ktData = t; ktheme = ktLocalOff() ? null : t; applyKT(); ktInfo(); $('#ktDel').hidden = false;
        await Core.modifyJSON(THEME, {}, function () { return t; }, '카톡 테마');
        toast('테마 적용했습니다');
      } catch (err) { toast(/zip|central|signature|end of data/i.test(err.message || '') ? 'ZIP 파일이 아닙니다. .ktheme 원본 파일인지 확인해 주세요' : (err.message || '테마를 못 읽었습니다')); }
      return;
    }
    if (e.target.id !== 'pfIn') return;
    var f = e.target.files[0]; e.target.value = ''; if (!f) return;
    f = await cropPic(f); if (!f) return;
    toast('사진 올리는 중입니다');
    try {
      var up = await Core.uploadImage(f, 'profile'); set(draft, pickFor === 'main' ? 'ai_photo' : 'people.' + pickFor + '.ai_photo', up.path);
      dirty = true; $('#saveBar').hidden = false; var a = $('[data-pf="' + pickFor + '"]'); a.innerHTML = '<img alt="">'; a.firstChild.src = up.url;
    }
    catch (err) { fail(err); }
  });
  $('#bRevert').onclick = function () { renderSettings(); };
  $('#setBack').onclick = function () { showSec(''); };
  $('#appReload').onclick = function () {
    if (dirty) { toast('저장하거나 되돌려 주세요'); return; }
    var u = location.pathname + '?r=' + Date.now() + location.hash;
    location.replace(u);
  };
  $('#bSave').onclick = async function () {
    var b = $('#bSave'); b.disabled = true;
    var base = JSON.parse(JSON.stringify(cfg || {})), mine = draft;
    try {
      cfg = await Core.modifyJSON(CFG, {}, function (d) {
        // 고친 칸만 반영
        var keys = ['ai_name', 'user_name', 'timezone', 'ai_photo', 'temperature', 'max_bubbles', 'one_sentence', 'max_chat_replies_per_day', 'max_letter_replies', 'memory_every', 'memory_chars', 'history', 'history_days', 'models.main', 'models.light', 'reply_delay', 'allow_ignore', 'first_msg', 'quiet_from', 'quiet_to', 'ai_react', 'nai_on', 'ai_status', 'web_search', 'ig_space', 'cy_year', 'ig_now', 'cy_freq', 'world_2004', 'world_now', 'nai_style', 'nai_neg', 'nai_model', 'nai_sampler', 'nai_steps', 'nai_scale', 'nai_rescale', 'nai_seed', 'nai_size', 'loose_space', 'call_first', 'nai_styles', 'nai_pick']
          .concat(FIELDS.map(function (f) { return f.k; })).concat(['rooms', 'prompt.group']);
        keys.forEach(function (k) { if (JSON.stringify(get(mine, k)) !== JSON.stringify(get(base, k))) set(d, k, get(mine, k)); });
        return d;
      }, '설정');
      toast('저장했습니다'); renderHead(); renderSettings(); renderChat(); renderRooms(); renderFriends();
    } catch (err) { fail(err); }
    b.disabled = false;
  };

  async function openArchive() {
    var box = full('보관함'); box.innerHTML = '<div class="empty">불러오는 중</div>';
    var list;
    try { list = await Core.api('/contents/data/archive'); } catch (e) { box.innerHTML = '<div class="empty">' + (e.status === 404 ? '아직 없습니다' : esc(e.message)) + '</div>'; return; }
    var months = (list || []).map(function (f) { return f.name; }).filter(function (n) { return /^chat-\d{4}-\d{2}\.json$/.test(n); }).sort().reverse();
    if (!months.length) { box.innerHTML = '<div class="empty">아직 없습니다</div>'; return; }
    box.innerHTML = months.map(function (n) { var m = n.slice(5, 12); return '<button class="lrow" type="button" data-f="' + esc(n) + '"><b>' + m.slice(0, 4) + '년 ' + (+m.slice(5)) + '월</b></button>'; }).join('');
    box.onclick = async function (e) {
      var b = e.target.closest('[data-f]'); if (!b) return;
      box.innerHTML = '<div class="empty">불러오는 중</div>';
      try {
        var d = (await Core.readJSON('data/archive/' + b.dataset.f, { chat: [] })).data;
        box.innerHTML = '<div class="log" style="overflow:visible">' + (d.chat || []).map(function (m) {
          var t = vis(m.text) || (m.img ? '(사진)' : ''); if (!t) return '';
          return '<div class="row ' + (m.from === 'me' ? 'me' : 'him') + ' first"><div class="col"><div class="b">' + linky(t) + '</div></div><div class="meta"><span>' + esc(dayOf(m.at).slice(5)) + ' ' + timeLabel(m.at) + '</span></div></div>';
        }).join('') + '</div>';
        box.onclick = null;
      } catch (err) { box.innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; }
    };
  }

  // ------------------------------------------------------------ 시작
  if (Core.token() && Core.keyText()) start('vRooms'); else showSetup();

  // 키보드 올라오면 입력창을 키보드 바로 위에 붙이기 (아래 안전영역 여백 빼고, 앱 높이를 보이는 만큼만)
  (function () {
    var vv = window.visualViewport, app = document.querySelector('.app'); if (!app) return;
    var touch = matchMedia('(pointer:coarse)').matches;
    function typing() { var a = document.activeElement; return touch && a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio|range|file|button|submit|color)$/.test(a.type))); }
    function fit() {
      var h = vv ? vv.height : innerHeight, kb = typing() || innerHeight - h > 120;
      document.documentElement.classList.toggle('kb', kb);
      var atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      var act = document.activeElement, inApp = act && app.contains(act), ov = document.querySelector('.callov');
      if (kb && vv && (inApp || (ov && ov.contains(act)))) {
        if (window.scrollY) window.scrollTo(0, 0);
        if (inApp) { app.style.height = Math.round(vv.height) + 'px'; app.style.transform = vv.offsetTop ? 'translateY(' + Math.round(vv.offsetTop) + 'px)' : ''; }
        else {        // 통화 화면은 화면 전체를 덮은 채로, 보이는 칸 안에 내용만 맞춤 (뒤 채팅이 안 비치게)
          var top0 = Math.max(0, Math.round(vv.offsetTop)), bot0 = Math.max(0, Math.round(innerHeight - vv.offsetTop - vv.height));
          ov.style.height = ''; ov.style.transform = ''; ov.style.bottom = '';
          ov.style.paddingTop = top0 ? 'calc(env(safe-area-inset-top) + ' + (top0 + 20) + 'px)' : ''; ov.style.paddingBottom = (bot0 + 10) + 'px';
          var cs = ov.querySelector('.cscript'); if (cs) cs.scrollTop = cs.scrollHeight;
        }
      } else {
        app.style.height = ''; app.style.transform = '';
        if (ov) { ov.style.height = ''; ov.style.transform = ''; ov.style.bottom = ''; ov.style.paddingBottom = ''; ov.style.paddingTop = ''; }
      }
      var ly = document.getElementById('layer') || document.querySelector('.layer');      // 뜬 창(상태 고치기 등)도 키보드 위로
      if (ly) {
        if (kb && vv && act && ly.contains(act)) { if (window.scrollY) window.scrollTo(0, 0); ly.style.bottom = 'auto'; ly.style.height = Math.round(vv.height) + 'px'; ly.style.transform = vv.offsetTop ? 'translateY(' + Math.round(vv.offsetTop) + 'px)' : ''; ly.classList.add('kbup'); if (ly.querySelector('.full')) { ly.style.background = 'var(--bg)'; var sc = act.closest('.scroll'); if (sc) { var r = act.getBoundingClientRect(), rs = sc.getBoundingClientRect(); if (r.bottom > rs.bottom - 8 || r.top < rs.top) sc.scrollTop += r.top - rs.top - 60; } } }
        else if (ly.classList.contains('kbup') || ly.style.height) { ly.style.bottom = ''; ly.style.height = ''; ly.style.background = ''; ly.style.transform = ''; ly.classList.remove('kbup'); }
      }
      if (edKeep()) return;
      if (atEnd) log.scrollTop = log.scrollHeight;
    }
    var q = 0; function later() { fit(); clearTimeout(q); q = setTimeout(fit, 120); setTimeout(fit, 400); }
    if (vv) { vv.addEventListener('resize', later); vv.addEventListener('scroll', fit); }
    document.addEventListener('focusin', later); document.addEventListener('focusout', function () { setTimeout(fit, 60); });
    window.addEventListener('scroll', function () { var a = document.activeElement; if (document.documentElement.classList.contains('kb') && window.scrollY && a && (app.contains(a) || a.closest('.callov'))) fit(); });
  })();
})();

