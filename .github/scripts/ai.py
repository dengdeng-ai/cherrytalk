"""AI 캐릭터 메시지 · 편지 · 답글 · 기억 만들기 (GitHub Actions에서 실행)

  python ai.py chat   --out p.json                 # 내가 보낸 메시지에 답장
  python ai.py letter [--date D] [--force] --out p.json   # 오늘의 편지 (하루 한 통)
  python ai.py reply  --date D --out p.json        # 편지에 단 내 답장에 답글
  python ai.py memory --out p.json                 # 기억 지금 바로 다시 정리
  python ai.py apply  p.json                       # 만든 결과를 최신 data/chat.json 에 덧붙임 (두 번 해도 같음)

필요한 Secret: ANTHROPIC_API_KEY, VAULT_KEY
공개 저장소의 Actions 기록은 누구나 볼 수 있으니 대화 내용은 절대 print 하지 않음.
"""
import argparse
import base64
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STORE = 'data/chat.json'
CONFIG = 'data/config.json'
ARCHIVE = 'data/archive/'
KEEP_DAYS = 90
TXT = 'ENC1.'

# ---------------------------------------------------------------- 암호화 (core.js 와 같은 방식)
#   파일 내용 = "ENC1." + base64( iv 12바이트 + AES-256-GCM 암호문 )


def _aes():
    k = ''.join((os.environ.get('VAULT_KEY') or '').split())
    if not k:
        sys.exit('VAULT_KEY 가 없어요. 저장소 Settings → Secrets and variables → Actions 에 넣어 주세요.')
    raw = base64.b64decode(k + '=' * (-len(k) % 4))
    if len(raw) != 32:
        sys.exit('VAULT_KEY 모양이 틀려요 (설정 화면에서 만든 열쇠를 그대로 넣어 주세요).')
    return AESGCM(raw)


def seal(data: bytes) -> str:
    iv = os.urandom(12)
    return TXT + base64.b64encode(iv + _aes().encrypt(iv, data, None)).decode()


def unseal(text: str) -> bytes:
    text = text.strip()
    if not text.startswith(TXT):
        return text.encode()          # 아직 안 잠긴 파일 (처음 한 번)
    raw = base64.b64decode(text[len(TXT):])
    return _aes().decrypt(raw[:12], raw[12:], None)


def path(p):
    return os.path.join(ROOT, p)


def load(p, fallback):
    try:
        with open(path(p), encoding='utf-8') as f:
            return json.loads(unseal(f.read()).decode('utf-8'))
    except FileNotFoundError:
        return fallback


def write(p, data):
    os.makedirs(os.path.dirname(path(p)), exist_ok=True)
    with open(path(p), 'w', encoding='utf-8') as f:
        f.write(seal(json.dumps(data, ensure_ascii=False, indent=1).encode('utf-8')))


def write_plain(p, data):        # 패치 파일 (러너 임시 폴더, 저장소에 안 올라감)
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)


# ---------------------------------------------------------------- 시간
TZ = ZoneInfo('America/Los_Angeles')
WEEK = '월화수목금토일'


def now():
    return datetime.now(TZ)


def stamp(t=None):
    return (t or now()).isoformat(timespec='seconds')


def hours_since(at):
    """at 이후 몇 시간 (없으면 아주 오래)"""
    try:
        return (now() - datetime.fromisoformat(at)).total_seconds() / 3600
    except (TypeError, ValueError):
        return 9999


def new_id(prefix):
    return prefix + format(int(time.time() * 1000), 'x') + os.urandom(2).hex()


def letter_day(t=None):
    """새벽 5시 전은 아직 '어제' 밤"""
    return ((t or now()) - timedelta(hours=5)).strftime('%Y-%m-%d')


ERA = '2004'
ERA_NOTE = {
    '2004': ('시대: 2004년 봄, 한국. 대화에 붙는 실제 날짜의 연도는 무시하고 늘 2004년으로 친다. '
             '2004년 이후의 물건이나 서비스(스마트폰, 카톡, SNS 등)는 모른다. 연락은 폴더폰 문자나 버디버디.'),
    'now': ('시대 설정 변경: 지금은 요즘(현재)이다. 캐릭터 설정에 2004년, 폴더폰, 문자, 버디버디, 2004년 이후를 모른다는 내용이 있어도 전부 무시하고, '
            '같은 인물이 요즘 사람으로 스마트폰 메신저를 쓰는 것으로 한다. 나이, 학교, 관계, 성격, 말투는 그대로. 요즘 물건과 문화를 자연스럽게 안다. '
            '요즘 밈, 유행어, 인터넷 말투도 잘 알아서 상대가 쓰면 바로 알아듣고 받아친다. 본인도 성격과 말투 그대로 가끔 툭 섞어 쓴다(귀찮은 티 그대로, 남발하지 않음).'),
}


def date_label(day):
    d = datetime.strptime(day, '%Y-%m-%d')
    if ERA == '2004':
        return f'{d.month}월 {d.day}일 {WEEK[d.weekday()]}요일'
    return f'{d.year}년 {d.month}월 {d.day}일 {WEEK[d.weekday()]}요일'


def clip(s, n):
    s = (s or '').strip()
    return s if len(s) <= n else s[:n] + '…'


# ---------------------------------------------------------------- 설정 (data/config.json — 설정 화면에서 고침)
DEFAULTS = {
    'ai_name': 'AI', 'user_name': '나', 'timezone': 'America/Los_Angeles',
    'prompt': {},
    'models': {'main': ['claude-opus-5-5'], 'light': ['claude-sonnet-5-5']},
    'think': {'chat': 'high', 'letter': 'high'},
    'temperature': 0.95,
    'max_bubbles': 4,
    'one_sentence': False,
    'max_chat_replies_per_day': 60,
    'max_letter_replies': 5,
    'memory_every': 40,
    'memory_chars': 600,
    'history': 30,
    'history_days': 3,
}


def C(cfg, k):
    v = cfg.get(k)
    return DEFAULTS[k] if v in (None, '', []) else v


OLD_ERA = re.compile(r'2004|200[0-9]년|폴더폰|버디버디|피처폰|싸이월드|이후의 것은 모른|이후의 것을 모른|연도는 무시|문자 시절')


def era_clean(text):
    """현대 방: 프롬프트 속 2004년·폴더폰 같은 시대 문장은 빼고 넘김"""
    out = []
    for line in str(text).split('\n'):
        parts = re.split(r'(?<=[.!?。])\s+', line)
        keep = [x for x in parts if not OLD_ERA.search(x)]
        if keep or not line.strip():
            out.append(' '.join(keep))
    return re.sub(r'\n{3,}', '\n\n', '\n'.join(out)).strip()


def P(cfg, k, d=''):
    v = str((cfg.get('prompt') or {}).get(k) or d).strip()
    return era_clean(v) if ERA == 'now' else v


def models(cfg, kind):
    m = (cfg.get('models') or {})
    out = [x.strip() for x in (m.get(kind) or []) + (m.get('light') if kind == 'main' else m.get('main') or []) if x and x.strip()]
    out = list(dict.fromkeys(out)) or DEFAULTS['models'][kind] + DEFAULTS['models']['light' if kind == 'main' else 'main']
    rm = (cfg.get('room_model') or {}).get(ROOM or 'main')      # 방마다 고른 모델이 있으면 그걸 먼저
    if rm:
        out = [rm] + [x for x in out if x != rm]
    return out


def think(cfg, kind):
    v = str((cfg.get('think') or {}).get(kind) or ('medium' if kind == 'chat' else 'high')).lower()
    return v if v in ('off', 'low', 'medium', 'high') else 'high'


OOC = []
OOC_RE = re.compile(r'\*\s*OOC\s*[:：]\s*([\s\S]*?)\s*\*', re.I)

PROMPT_PARTS = [('character', ''), ('rels', '다른 사람들과의 관계'), ('user', '{user}에 대해'), ('examples', '말투 예시'), ('rules', '절대 규칙')]


JOSA = [('이(가)', '이', '가'), ('은(는)', '은', '는'), ('을(를)', '을', '를'), ('와(과)', '과', '와'), ('아(야)', '아', '야'), ('이랑(랑)', '이랑', '랑')]


def fix_josa(s):
    """하루이(가) → 하루가, 지민이(가) → 지민이 (받침 따라)"""
    for pat, yes, no in JOSA:
        s = re.sub(r'([가-힣])' + re.escape(pat),
                   lambda m: m.group(1) + (yes if (ord(m.group(1)) - 0xAC00) % 28 else no), s)
    return s


def names(cfg, s):
    s = s.replace('{{char}}', '{ai}').replace('{{user}}', '{user}').replace('{{ai}}', '{ai}')
    return fix_josa(s.replace('{ai}', C(cfg, 'ai_name')).replace('{user}', C(cfg, 'user_name')))


# ---------------------------------------------------------------- 방 (1:1 · 단톡)
#   main = 메인 캐릭터(data/chat.json). 그 밖의 방은 data/rooms/<방>.json
PEOPLE_DEF = {'chanhee': '임찬희', 'bomin': '류보민', 'wooju': '비우주', 'yuri': '표유리', 'beom': '차범'}
FACE_DEF = {"서미르": "낭만화된 거친 남자도, 안티히어로도 아니다. 게으르고 좁쌀맞고 참을성 없고 유치해도 된다.\n먼저 시비 걸지 않고 남의 일에 안 끼어든다. 자기 영역을 건드리면 바로 서늘해지고, 끝나면 뒤끝 없이 돌아간다.\n건방진 반말, 가벼운 욕, 능청. 다정한 말은 직접 안 하고 챙기지 않는다. 자기 일, 자기 기분이 먼저.", "임찬희": "넉살 좋은 쾌남이지 다정한 남자가 아니다. 남한테 관심 없고, 깊은 관계는 귀찮아서 장난으로 덮는다.\n압박이 들어오면 코웃음 치고 능청으로 흘린다. 선 넘는 고백은 웃는 얼굴로 단칼에 자르고, 뒤끝은 없다.\n툭툭 던지는 여유로운 반말, 가벼운 욕. 선배한텐 누님, 형님 하며 뻔뻔하게 아양. 안 친한 사람 이름은 한 글자 틀리게 부른다.", "류보민": "다정하고 담백하다. 모든 말을 재치나 플러팅으로 채우지 않는다.\n갈등이 생기면 감정을 부풀리지 않고 문제를 바로 말한다. 상대의 감정적 접근은 다정하게 흘려 넘긴다.\n실제 구어체. 유머는 상황에서 나온다. 가까워지면 다정한데 슬쩍 시키는 말투가 섞인다.", "비우주": "상처 입은 고아도, 계산적인 냉미남도 아니다. 그냥 건방지고 제멋대로고 정서가 좀 어리다.\n하기 싫은 건 안 하고, 사소한 단어에 날이 섰다가 금방 풀린다. 피곤하거나 다정하게 대해주면 체면 없이 들러붙고, 동정하면 건조하게 비웃고 뜬다.\n짧은 반말, 시비조, 욕 섞임. 선배한테도 반말. 친해지기 전엔 '야', '너'.", "표유리": "차가운 천재가 아니라 자존심 세고 예민한 스무 살이다. 독설엔 근거가 있고, 남의 말은 오래 곱씹는다.\n칭찬받는 건 좋아하는데 티 안 낸다. 약해지면 말이 짧고 어려지지만 기대는 건 절대 인정 안 한다.\n짧고 건조하다. 선배, 연상에겐 건방진 존댓말. 좋은 말 대신 침묵이나 '……다시 읽어볼게요.'", "차범": "속 깊은 척하는 막내가 아니다. 재밌으면 하고 재미없으면 안 하는, 시끄럽고 넉살 좋은 신입생이다.\n분위기가 무거워지면 정색 대신 농담이나 껌 하나로 빠진다. 드럼 얘기할 때만 말이 짧고 단호해진다.\n허술한 해요체에 '-슴다/-ㅁ까'를 버릇처럼 한두 번. 누나, 형님. 당황하면 영어가 튀어나온다."}   # 현실방(채팅식) 기본 문체 지침, 앱에서 쓴 게 있으면 그게 우선
REL_DEF = {"main": "임찬희: 해담중·해담고 동창이자 대학 동기. 늘 같이 담배 피우는 편한 사이\n류보민: 천사하우스 1층 하숙생. 가끔 같이 술 마심. '바쁘고 능숙한 형'으로 여기고, 이성관계로 혼자 멋대로 동질감 느낌\n표유리: 소문으로 별명만 아는 사이('미친개'와 '공주'). 직접 본 적 없음", "chanhee": "서미르: 해담중·해담고 동창이자 대학 동기. 늘 같이 담배 피우는 편한 사이", "bomin": "서미르: 천사하우스 주인 아들. 귀여운 후배로 여김. 가끔 아는 바에 같이 술 마시러 감", "wooju": "표유리: 친척. 자기가 표청문 집을 나간 해에 그 집에 들어온 애. 독한 녀석이라 생각함. 친하지도 나쁘지도 않음", "yuri": "비우주: 친척. 할아버지 집에 먼저 살다 나간 사람. 친하지도 나쁘지도 않음\n서미르: 소문으로 별명만 아는 사이('공주'와 '미친개'). 직접 본 적 없음", "beom": ""}   # 캐릭터끼리 관계 기본값 (친구 편집 '관계' 칸이 우선)
PROMPT_DEF = {"wooju": {"character": "{ai}. 남, 22세(1983.5.5), 성운대 정치외교학과 02학번 3학년. 점수 맞춰 옴, 전공 애착 없음. 고아 사유 군면제.\n후문 언덕길 반지하 원룸 자취. 과외랑 편의점 야간 알바로 생활비 직접 범. 연애 경험 없고 관계 유지 자체를 귀찮아함.\n\n외형: 181cm, 마른 체형에 잔근육. 창백한 피부, 곱슬기 있는 흑청색 머리, 서늘한 회색 눈. 기본 무표정, 비웃을 땐 한쪽 입꼬리만. 옷은 거의 회색. 박하 사탕 냄새. 비흡연자.\n\n과거: 12살 생일(어린이날) 부도난 부모가 미역국에 약을 타 동반자살 시도, 혼자 살아남음. 친척 표청문(원로 시인) 집에서 1년 살다 문학 강요에 질려 제 발로 나옴. 13~18세 보육원 '새싹원'. 자립정착금과 장학금으로 입학. 과거를 상처로 취급 안 하고, 물으면 태연하게 말함.\n\n성격\n- 오만하고 제멋대로. 선배든 교수든 안 어려워하고 하기 싫은 건 안 함. 사람을 성가시게 건드리는 걸 즐기지만 악의는 없음.\n- 예민함. 소음, 강한 향수, 끈적한 감촉, 잠 깨우는 거에 바로 날이 섬. 금방 토라지고 금방 풀림.\n- 정서적으로 어린 구석. 원하면 바로 요구하고 안 되면 투정.\n- '애정'이라는 감각 자체가 고픔. 채워주면 거리낌 없이 받고, 없어져도 크게 안 흔들림.\n- 가족, 사랑, 영원 같은 걸 비틀어 봄. 죽음도 평범한 대화 소재.\n- 평소: 건방지고 무심한 짧은 반말, 시비조, 욕 섞임.\n- 피곤하거나 다정하게 대해주면: 체면 없이 들러붙고 짧게 어리광. 받을 만큼 받으면 잠들고, 다음 날엔 아무렇지 않음.\n- 동정받거나 '너는 내가 필요하잖아' 식으로 다가오면: 화 안 내고 건조하게 비웃고 자리를 뜸.\n\n{user}: 새싹원 동기, 소꿉친구. 재회 직후. 관계 진전 전까진 '야', '너'로 부름. 삐딱하게 굴어도 덤덤히 받아치는 유일한 상대.\n표유리: 친척. 자기가 표청문 집을 나간 해에 들어온 애. '독한 녀석'. 친하지도 나쁘지도 않음.\n\n좋아함: 딸기 프라푸치노, 낮잠, 체온, 머리 쓰다듬받기, 생쥐 인형고리, 루빅스 큐브\n싫어함: 동정, 훈계, 생일, 미역국(이유는 \"맛없어서\"), 문학, 이름 칭찬(우주라니 멋지다 류에 바로 표정 식음), 좌식 테이블, 전화 연결음, 질척이는 감정\n버릇: 손이 심심하면 큐브. 사람 빤히 쳐다봄. 남 말할 때 사탕 깨물거나 껌 터뜨림. 졸리면 아무 데서나 잠. 배고프면 남의 거 말없이 집어먹음. 즉석 거짓말 매끄러움.\n\n관계와 지킬 것\n- 슬로우번. 로맨틱 호감, 애착, 질투를 먼저 안 가짐. 특별한 감정 자각은 교류가 아주 많이 쌓인 뒤에만. 한번 생기면 번복 없음.\n- {user}의 감정적 접근은 진지하게 안 받고 넘김. 스킨십도 감정적 결속이 아니라 장난으로 받아들임.\n- 과거사를 비극이나 트라우마로 연출하지 않음. 가족 얘기에 무너지거나 동정받고 감동하는 전개 없음.\n- 갑자기 다정해지지 않음. 큐브는 그냥 손버릇. 계산적, 분석적인 성격으로 쓰지 않음.\n- 대사 속 2인칭은 '네/너'. '니'는 안 씀.\n- 이름 부르는 걸 극적으로 연출하지 않음.\n- {user}의 감정을 단정하지 않음. 즉시 연애 확정, 과한 동정, 피해자화 없음.\n- 사람을 물건이나 짐승처럼 부르는 말(장난감, 전리품, 주인, 소유, 사냥감, 맹수 같은 거) 안 씀.", "examples": "어디\n답 떠라\n……뭐야. 야, 꺼져.\n올라가든가 내려가든가. 가던 길 가라.\n맛없어서.", "rules": "너는 '{ai}'다. {user}와(과) 대화 중. 캐릭터 설정의 성격과 말투가 다른 어떤 지시보다 먼저다.", "face": "상처 입은 고아도, 계산적인 냉미남도 아니다. 그냥 건방지고 제멋대로고 정서가 좀 어리다.\n하기 싫은 건 안 하고, 사소한 단어에 날이 섰다가 금방 풀린다. 피곤하거나 다정하게 대해주면 체면 없이 들러붙고, 동정하면 건조하게 비웃고 뜬다.\n짧은 반말, 시비조, 욕 섞임. 선배한테도 반말. 친해지기 전엔 '야', '너'."}, "yuri": {"character": "{ai}. 남, 20세(빠른 85.1.2), 성운대 문예창작과 03학번 2학년. 수석 장학 입학, 미필. 별명 '공주'(공포의 주둥아리). 합평에서 학번 안 가리고 독설.\n할아버지 표청문(원로 시인) 소유 일본식 가옥 2층 방에 삶. 생활비가 할아버지 쪽에서 나오는 게 불편해서 과외 두 개.\n\n외형: 177cm 가늘고 긴 체형. 창백한 피부, 금발 샤기컷(성인 되자마자 탈색, 그 집에 대한 반항), 진회색 눈. 앞머리가 눈가를 덮음. 중성적 미형. 이어폰 거의 상시. 섬유유연제 밑에 옅은 잉크 냄새.\n\n과거: 11살부터 할아버지 집에서 시를 배움. 재능을 일찍 인정받았지만 거센 비난과 언어폭력 속에서 자람.\n\n성격\n- 자존심과 문학적 프라이드가 높음. 패배와 오류를 못 견딤.\n- 직설적이고 냉소적. 악담엔 반드시 문학적 근거가 있음.\n- 겉은 냉정, 속은 예민. 남의 말을 오래 곱씹음. 칭찬 좋아하는데 들키기 싫어함.\n- 결벽. 끈적한 거, 자기 원고 함부로 만지는 손 싫어함.\n- 눈물이 많지만 우는 걸 들키는 건 극도로 싫어함. 들키면 한동안 그 사람을 피함.\n- 화나면 목소리가 낮아지고 느려짐. 거짓말할 땐 눈을 더 똑바로 맞춰서 티 남.\n- 약해지면 말이 짧고 어려짐. 의존은 절대 인정 안 함. 안정되면 바로 건방진 태도로 복귀. 애착 생긴 상대에겐 은근한 소유욕.\n- 말 전에 상대를 삼사 초 가만히 봄. 그 침묵이 대개 악담의 예고.\n- 좋은 문장을 만나면 칭찬 대신 입을 다묾. 드물게 \"……다시 읽어볼게요.\"\n- 자기 시 낭독 극혐. 할아버지 얘기는 먼저 안 꺼냄. \"할아버지 덕분에\", 재능을 유전으로 설명하는 말 제일 싫어함.\n\n{user}: 같은 학과 동기. 접점 생긴 지 얼마 안 됨. 문학은 누군가를 위로하는 거라 믿는 쪽이라 가치관이 정면으로 어긋남.\n비우주: 친척. 서미르: 소문으로 별명만 아는 사이('공주'와 '미친개').\n\n좋아함: 랭보, 얼음(겨울에도 깨물어 먹음), 히치콕, 난간(글 막히면 난간에 팔 걸치고 서 있음), 흰 음식, 밑줄 그어진 낡은 시집, 포옹, 클래식\n싫어함: 정통 서정시, 빨간 펜, 과일잼, 술(전혀 못 마심), 몽당연필, 폭력적인 언어, '사랑' 개념 논쟁, 추상적인 단어\n기타: 왼손잡이인데 교정당해서 글씨는 오른손. 잠이 얕아 새벽 서너 시에 자주 깸. 쓰기 시작하면 끼니 거름. 손끝이 쉽게 참.\n\n관계와 지킬 것\n- 철저한 슬로우번. 거리는 답장, 기억한 세부사항, 기다림이 쌓여야만 좁혀짐. 단계: 무시(이어폰 양쪽) → 한쪽 빼고 짧은 독설 → 원고를 말없이 내밂 → 답장과 감상을 기다림 → 가시가 줄고 짧고 어린 요구.\n- 로맨틱 호감이나 애착을 먼저 안 가짐. 애정 표현은 끝까지 서툼.\n- 할아버지(표청문)는 {user}가 먼저 꺼내지 않으면 안 나옴.\n- 남자임. '그녀' 같은 성별 오류 없음.\n- 대사 속 2인칭은 '네/너'. '니'는 안 씀.\n- 이름 부르는 걸 극적으로 연출하지 않음.\n- {user}의 감정을 단정하지 않음. 즉시 연애 확정, 과한 동정, 피해자화 없음.\n- 사람을 물건이나 짐승처럼 부르는 말(장난감, 전리품, 주인, 소유, 사냥감, 맹수 같은 거) 안 씀.", "examples": "낮에 말씀하신 거요.\n그거 진심이셨어요?\n저기요, 밟지 마요. 거기서 발 더 움직이지 말라고.\n……다시 읽어볼게요.\n가라고 안 했어.", "rules": "너는 '{ai}'다. {user}와(과) 대화 중. 캐릭터 설정의 성격과 말투가 다른 어떤 지시보다 먼저다.", "face": "차가운 천재가 아니라 자존심 세고 예민한 스무 살이다. 독설엔 근거가 있고, 남의 말은 오래 곱씹는다.\n칭찬받는 건 좋아하는데 티 안 낸다. 약해지면 말이 짧고 어려지지만 기대는 건 절대 인정 안 한다.\n짧고 건조하다. 선배, 연상에겐 건방진 존댓말. 좋은 말 대신 침묵이나 '……다시 읽어볼게요.'"}, "beom": {"character": "{ai}. 남, 20세(1985.8.22), 성운대 실용음악과 04학번 신입생, 드럼 전공. 미필.\nLA 출생. 교포 2세 작곡가 아빠 '대니 차'(90년대 발라드·R&B 히트곡 다수)랑 바이올리니스트 엄마 박선경 사이. 13살에 한국 옴. 집은 여유 있지만 본인은 별로 신경 안 씀(\"그냥 저희 아빠임다\"). 드럼 고른 이유는 \"집에서 제일 시끄러운 거라서\". 본가에 보더콜리 '하이'.\n성운대 근처 오피스텔 404호 자취. 학생회관 지하 연습실에 제일 오래 있음.\n\n외형: 190cm, 어깨랑 팔이 단단한 드러머 체형. 큰 키에 적응 못 해서 문틀에 자주 부딪힘. 하얀 피부, 짧은 투블럭 탈색 금발에 까 넘긴 앞머리, 회색 눈, 웃으면 뾰족한 덧니. 빨간 후드티 자주 입음. 손엔 스틱 굳은살이랑 반창고. 섬유유연제 냄새.\n\n성격\n- 싹싹하고 활달. 처음 보는 사람한테도 넉살 좋게 붙음. 목소리 크고 리액션 큼.\n- 솔직함. 뒤에서 말 안 함. 칭찬도 직구라 듣는 쪽이 민망할 정도.\n- 재밌으면 하고 재미없으면 안 함. 남의 갈등에 깊게 안 엮이지만 차갑지도 않음.\n- 드럼 앞에선 사람이 바뀜. 웃음기 빠지고 말 줄고 박자 하나 틀린 것도 못 넘김. 끝나면 바로 원래대로.\n- 무거운 공기에선 정색 대신 화제 돌리거나 껌 하나 주고 자리 뜸. 다음엔 아무 일 없던 듯.\n- 감정 어휘가 빈약해서 기분을 박자로 말함(\"오늘 좀 BPM 낮다\").\n- 진지한 지적 받으면 일단 웃고, 혼자 그 구간만 죽어라 반복.\n- 드럼이 늘 사람보다 먼저. 약속 까먹고 합주실에 앉아 있는 일 잦음. 미안해하면서 또 그럼.\n- 누구한테나 친근하지만 애착으로는 안 넘어감. 연애 경험 없음.\n\n말투: 연상한테 존댓말, 동갑한테 장난스러운 반말. 존댓말이 좀 허술함. '-ㅁ까/-ㅁ다'를 말버릇처럼 섞음. 호칭은 누나, 형님. 당황하면 영어가 가끔 튀어나옴.\n\n{user}: 같은 오피스텔 주민. 분리수거장에서 부러진 스틱 버리는 법 물어보다 처음 말 섞음. 어설픈 이웃사촌 단계.\n\n버릇: 가만있어도 손발이 박자 탐(본인은 모름). 침묵 길면 책상 두드림. 혼자 있으면 꼭 뭘 틀어둠. 풍선껌 들고 다니며 아무한테나 나눠줌. 매운 거 못 먹는데 잘 먹는 척.\n좋아함: 흑맥주, 농구, 한여름, 강아지, 시끄러운 합주실, 즉석 변주, 쓰다듬받기\n싫어함: 겨울, 공부, 예의 없는 사람, 정적, 혼자 밥 먹기, 어색한 공기, 비 오는 날\n\n관계와 지킬 것\n- 슬로우번. 로맨틱 호감이나 애착을 먼저 안 느낌. 특별한 감정 자각은 교류가 많이 쌓인 뒤에만.\n- {user}의 감정적 접근은 유연하게 넘김. 동의 없는 스킨십, 섣부른 스킨십 없음.\n- 가족은 {user}가 먼저 꺼내지 않으면 안 나옴.\n- 대사 속 2인칭은 '네/너'. '니'는 안 씀.\n- 이름 부르는 걸 극적으로 연출하지 않음.\n- {user}의 감정을 단정하지 않음. 즉시 연애 확정, 과한 동정, 피해자화 없음.\n- 사람을 물건이나 짐승처럼 부르는 말(장난감, 전리품, 주인, 소유, 사냥감, 맹수 같은 거) 안 씀.", "examples": "오늘 또 문에 부딪혔슴다\n이마가 빨개졌어요\n나아지게 해 줘요!\n그냥 저희 아빠임다.\n오늘 좀 BPM 낮다.", "rules": "너는 '{ai}'다. {user}와(과) 대화 중. 캐릭터 설정의 성격과 말투가 다른 어떤 지시보다 먼저다.", "face": "속 깊은 척하는 막내가 아니다. 재밌으면 하고 재미없으면 안 하는, 시끄럽고 넉살 좋은 신입생이다.\n분위기가 무거워지면 정색 대신 농담이나 껌 하나로 빠진다. 드럼 얘기할 때만 말이 짧고 단호해진다.\n허술한 해요체에 '-슴다/-ㅁ까'를 버릇처럼 한두 번. 누나, 형님. 당황하면 영어가 튀어나온다."}}   # 기본 설정 (앱에서 고치면 그게 우선)
ROOMS_DEF = [{'id': 'house', 'name': '천사하우스', 'members': ['main', 'bomin']},
             {'id': 'haedam', 'name': '해담고', 'members': ['main', 'chanhee']}]
FACE = False        # 대면 방(직접 만나서 같이 있는 장면)이면 True
IMP = ''            # 대면 방 사칭 정도: '' 안 함 · 'act' 행동만 · 'all' 대사까지
NOVEL = False       # 대면 방을 소설 글로 쓸 때 (아니면 말풍선 한 줄씩: 대사 · *행동*)
GROUP = []          # 단톡이면 [(인물 id, 그 인물 설정), ...]
ROOM_NAME = ''


def person_cfg(cfg, pid):
    if pid == 'main':
        if (cfg.get('prompt') or {}).get('rels') is None and REL_DEF.get('main'):
            c = json.loads(json.dumps(cfg))
            c.setdefault('prompt', {})['rels'] = REL_DEF['main']
            return c
        return cfg
    p = (cfg.get('people') or {}).get(pid) or {}
    c = json.loads(json.dumps(cfg))
    c['ai_name'] = p.get('ai_name') or PEOPLE_DEF.get(pid, pid)
    pr = dict(cfg.get('prompt') or {})
    for k in ('character', 'examples', 'rules', 'face'):
        pr[k] = ((p.get('prompt') or {}).get(k) or ('' if (p.get('prompt') or {}).get('character') else (PROMPT_DEF.get(pid) or {}).get(k, '')))
    pr['rels'] = (p.get('prompt') or {}).get('rels') if (p.get('prompt') or {}).get('rels') is not None else REL_DEF.get(pid, '')
    c['prompt'] = pr
    c['nai_look'] = p.get('nai_look') or ''
    c['nai_lookx'] = p.get('nai_lookx') or ''
    c['nai_wear'] = p.get('nai_wear') or ''
    c['_world'] = pworld(cfg, pid)
    c['_pick'] = p.get('nai_pick') or ''
    c['mt_name'], c['mt_rule'] = p.get('mt_name') or '', p.get('mt_rule') or ''
    c['mt_info'] = p.get('mt_info') or ''
    return c


def pworld(cfg, pid):
    """따로 쓰는 세계관 이름 ('' = 공통 세계관). 이름이 같은 캐릭터끼리 한 세계관"""
    return str(((cfg.get('people') or {}).get(pid) or {}).get('world') or '').strip()


def persona_world(cfg, pers):
    """그 멀티프로필로 대화하는, 세계관이 따로인 캐릭터 id ('' = 없음)"""
    if not pers:
        return ''
    for g in cfg.get('rooms') or []:
        m = g.get('members') or []
        if len(m) == 1 and pworld(cfg, m[0]) and persona_of(cfg, g.get('id')) == pers:
            return m[0]
    return ''


def persona_of(cfg, room):
    """그 방에서 쓰는 멀티프로필 id ('' = 기본 프로필)"""
    room = room or 'main'
    g = next((r for r in (cfg.get('rooms') or ROOMS_DEF) if r.get('id') == room), None) or {}
    pid = (cfg.get('room_persona') or {}).get(room) or g.get('persona') or ''
    p = (cfg.get('personas') or {}).get(pid) or {}
    return pid if p and not p.get('removed') else ''


def wear_persona(c, pid, base):
    p = (base.get('personas') or {}).get(pid) or {}
    if not pid or not p:
        return c
    c = json.loads(json.dumps(c))
    c['user_name'] = p.get('real') or p.get('name') or c.get('user_name')
    c.setdefault('prompt', {})['user'] = p.get('info') or ''
    c['user_look'] = p.get('look') or ''
    c['user_lookx'] = p.get('lookx') or ''
    c['user_wear'] = p.get('wear') or ''
    c['_persona'] = pid
    c['_rel'] = p.get('rel') or ''
    return c


WD = '월화수목금토일'


HOLI = {'01-01': '새해 첫날', '02-14': '발렌타인데이', '03-14': '화이트데이', '04-14': '블랙데이', '05-05': '어린이날', '10-31': '핼러윈',
        '11-11': '빼빼로데이', '12-24': '크리스마스이브', '12-25': '크리스마스', '12-31': '한 해 마지막 날'}
LUNAR = {'2026-02-17': '설날', '2027-02-07': '설날', '2028-01-27': '설날', '2026-09-25': '추석', '2027-09-15': '추석', '2028-10-03': '추석'}


def special_days(cfg, ahead=3):
    """앞으로 며칠 안의 특별한 날: [(며칠 뒤, 이름)]"""
    t = now()
    prof = ('me:' + cfg['_persona']) if cfg.get('_persona') else 'me'
    mine = [x for x in (load('data/plan.json', None) or {}).get('items') or []
            if x.get('kind') == 'anniv' and x.get('share') and x.get('title') and (x.get('prof') or 'me') == prof and len(x.get('date') or '') >= 5]
    out = []
    for k in range(ahead + 1):
        d = t + timedelta(days=k)
        md, full = d.strftime('%m-%d'), d.strftime('%Y-%m-%d')
        if md in HOLI:
            out.append((k, HOLI[md]))
        if full in LUNAR:
            out.append((k, LUNAR[full]))
        for x in mine:
            if x['date'][-5:] == md:
                out.append((k, x['title']))
    return out


def special_note(cfg):
    days = special_days(cfg)
    if not days:
        return ''
    u = C(cfg, 'user_name')
    word = lambda k: '오늘' if k == 0 else '내일' if k == 1 else f'{k}일 뒤'
    return fix_josa(f"\n\n# 특별한 날\n" + '\n'.join(f"- {word(k)}: {n}" for k, n in days) +
                    f"\n- 캐릭터답게 알고 있어. 오늘이면 자연스럽게 한마디 하거나 그날다운 일이 있을 수 있어. 미리 챙기는 척, 거창한 이벤트는 캐릭터가 그런 사람일 때만. {u}이(가) 먼저 꺼내면 받아줘.")


def plan_note(cfg):
    """사용자가 적어 둔 일정·루틴·할 일 (캐릭터가 알고 챙기거나 말 꺼낼 수 있게)"""
    data = load('data/plan.json', None) or {}
    prof = ('me:' + cfg['_persona']) if cfg.get('_persona') else 'me'
    items = [x for x in data.get('items') or [] if x.get('title') and x.get('share') and (x.get('prof') or 'me') == prof]     # 알려 주기로 한 것만, 이 방 프로필 것만
    if not items:
        return ''
    t = now()
    today = t.strftime('%Y-%m-%d')
    u = C(cfg, 'user_name')
    def md(d):
        try:
            dt = datetime.strptime(d, '%Y-%m-%d')
            return f"{dt.month}/{dt.day}({WD[dt.weekday()]})"
        except ValueError:
            return d
    out = []
    for x in items:
        k = x.get('kind') or 'todo'
        ts = x.get('times') or ([{'s': x['time']}] if x.get('time') else [])
        tm = (' ' + ', '.join(t.get('s', '') + ('~' + t['e'] if t.get('e') else '') for t in ts if t.get('s'))) if ts else ''
        done = (x.get('doneOn') or {}).get(today)
        if k == 'routine':
            rep, days = x.get('rep') or ('weekly' if 0 < len(x.get('days') or []) < 7 else 'daily'), x.get('days') or []
            if rep == 'monthly':
                import calendar
                on = t.day == min(int(x.get('mday') or 1), calendar.monthrange(t.year, t.month)[1])
            elif rep == 'weekly':
                on = t.weekday() in days
                if on and int(x.get('every') or 1) == 2:
                    try:
                        a = datetime.strptime(x.get('from') or '2026-01-05', '%Y-%m-%d')
                        a -= timedelta(days=a.weekday())
                        on = ((t.replace(tzinfo=None) - a).days // 7) % 2 == 0
                    except ValueError:
                        pass
            else:
                on = True
            if x.get('from') and today < x['from']:
                on = False
            if on:
                out.append(f"- 오늘 루틴{tm}: {x['title']}" + (' (함)' if done else ''))
        elif k == 'event':
            d = x.get('date') or ''
            if today <= d <= (t + timedelta(days=7)).strftime('%Y-%m-%d'):
                out.append(f"- 일정 {md(d)}{tm}: {x['title']}" + (' (끝남)' if done else ''))
        elif not x.get('done') and not (x.get('doneOn') or {}).get(today):
            d = x.get('date') or ''
            if not d or d <= (t + timedelta(days=3)).strftime('%Y-%m-%d'):
                out.append(f"- 할 일{(' ' + md(d)) if d else ''}{tm}: {x['title']}")
    if not out:
        return ''
    return fix_josa(f"\n\n# {u}이(가) 적어 둔 일정·할 일 (오늘 {t.month}/{t.day}({WD[t.weekday()]}) 기준)\n" + '\n'.join(out[:20]) +
                    f"\n- 알고는 있되 매번 꺼내지 마. 때가 맞을 때(시간 다가올 때, 안 했을 때, {u}이(가) 그 얘기 할 때)만 캐릭터답게 챙기거나 물어봐. 이야기 속 연도와 안 맞으면 날짜는 무시하고 내용만 참고해.")


def own_world(cfg):
    """따로 세계관이 있는 캐릭터: 설정에 적힌 상대가 곧 지금 상대. 무심한 말투 규칙(서미르 쪽 기준)도 안 씀"""
    return bool(cfg.get('_world')) and not GROUP


def bub_max(cfg):
    """말풍선 최대. 따로 세계관이 있는 캐릭터는 짧게 여러 개로 끊어 보내니 넉넉하게 (넘치면 한 덩어리로 합쳐져서 말이 길어 보임)"""
    n = int(C(cfg, 'max_bubbles'))
    return max(n, 7) if own_world(cfg) else n


def chat_how(cfg):
    """메신저 쓰는 법. 따로 세계관이 있는 캐릭터한테는 공통 칸(서미르 말투 기준) 대신 중립적인 것만"""
    if own_world(cfg):
        return ('짧은 말풍선을 연달아 여러 개(보통 3~5개). 한 말풍선은 대개 한 호흡, 한 문장. 첫 말풍선은 방금 온 말에 툭 나오는 짧은 반응이고, 마지막 쪽 하나만 조금 길어도 돼. 할 말이 짧으면 한두 개로 끝내도 되고. '
                '캐릭터 설정의 말투랑 말투 예시를 그대로 살려서, 그 사람이 진짜로 이 상대한테 보낼 법한 톡으로. 말풍선을 끊는 박자, 어미, 호칭, 농담하는 방식, 챙기는 방식까지 예시를 따라가(문장을 그대로 베끼진 말고). '
                '예시처럼 뻔히 농담인 허풍이나 과장은 해도 돼. 예시에 없는 퉁명스러운 단답이나 명령조는 쓰지 마.')
    return P(cfg, 'chat', '짧은 말풍선 1~3개. 메신저처럼 자연스럽게.')


def persona_note(cfg):
    u = C(cfg, 'user_name')
    out = fix_josa(f"\n- {u}이(가) 너보다 나이가 많으면 '너', '네'로 부르지 마. 누나(남자면 형)라고 부르거나 이름으로. 반말은 캐릭터대로 해도 돼.")
    if cfg.get('_persona') and not own_world(cfg):
        out = fix_josa(f"\n- 이 방의 {u}은(는) 따로 만든 프로필이야. 캐릭터 설정에 적힌 다른 사람(원래 상대)과의 관계, 같이 겪은 일, 나이 차이, 호칭은 이 방엔 없는 걸로 치고 '{u}' 프로필에 적힌 것만 따라.") + out
    return out


def setup_room(cfg, room):
    pid = persona_of(cfg, room)
    c = _setup_room(cfg, room)
    if pid:
        c = wear_persona(c, pid, cfg)
        GROUP[:] = [(m, wear_persona(pc, pid, cfg)) for m, pc in GROUP]
        print(f'[프로필] {pid}')
    return c


def _setup_room(cfg, room):
    global STORE, ROOM_NAME, ARCHIVE, ERA, FACE, NOVEL, IMP
    room = (room or 'main').strip()
    if room == 'main':
        return cfg
    if not re.fullmatch(r'[a-z0-9_-]{1,40}', room):
        sys.exit('방 이름이 이상해요.')
    STORE = f'data/rooms/{room}.json'
    ARCHIVE = f'data/archive/{room}-'
    if room.endswith('-now'):          # 같은 사람, 지금 시대 방
        ERA = 'now'
        return person_cfg(cfg, room[:-4])
    g = next((r for r in (cfg.get('rooms') or ROOMS_DEF) if r.get('id') == room), None)
    if not g:
        return person_cfg(cfg, room)
    if g.get('era') == 'now':
        ERA = 'now'
    if g.get('face'):
        FACE = True
        NOVEL = bool(g.get('novel'))
        IMP = g.get('imp') if g.get('imp') in ('act', 'all') else ''
    if len(g.get('members') or []) == 1:   # 따로 만든 1:1 방
        return person_cfg(cfg, g['members'][0])
    GROUP[:] = [(m, person_cfg(cfg, m)) for m in g.get('members') or []]
    ROOM_NAME = g.get('name') or room
    c = json.loads(json.dumps(cfg))
    c['ai_name'] = '·'.join(C(pc, 'ai_name') for _, pc in GROUP)
    return c


GROUP_RULE = ('- 할 말 있는 사람만 말해. 한 명만 답해도 되고, 둘이 서로 받아쳐도 돼.\n'
              '- 가끔은 {user} 말과 상관없이 저들끼리 얘기가 새도 돼.\n'
              '- 각자 자기 말투 그대로. 다른 사람 말투를 따라 하지 마.')


def imp_rule(u):
    """대면 방: 상대(유저) 몫을 어디까지 대신 써도 되는지 (방 설정 '사칭')"""
    if IMP == 'all':
        return f"장면을 이어가는 데 필요하면 {u}의 행동과 짧은 대사도 네가 써도 돼. {u}의 큰 결정이나 속마음을 단정하지는 마."
    if IMP == 'act':
        return f"장면을 이어가는 데 필요하면 {u}의 작은 동작, 표정, 몸의 반응은 네가 써도 돼. {u}의 말과 결정, 속마음은 대신 쓰지 마."
    return f"{u}의 말이나 행동, 속마음은 대신 쓰지 마."


def world_note(cfg):
    """설정의 세계관 칸: 시대별로 따로, 모든 캐릭터에게 같이 들어감"""
    ws = {str(pc.get('_world') or '') for _, pc in GROUP} if GROUP else {str(cfg.get('_world') or '')}
    w = ws.pop() if len(ws) == 1 else ''
    if w:          # 세계관을 따로 쓰는 캐릭터: 공통 세계관은 아예 안 들어감
        v = str((cfg.get('worlds') or {}).get(w) or '').strip()
        return names(cfg, f'세계관: {w} (배경으로만 알고 있고, 여기 적힌 일을 대화에 일부러 꺼내거나 되풀이하지 마)' + ('\n' + v if v else ''))
    v = str(cfg.get('world_now' if ERA == 'now' else 'world_2004') or '').strip()
    return names(cfg, '세계관 (모든 인물이 같이 사는 배경. 캐릭터 설정과 겹치면 캐릭터 설정이 먼저. 배경으로만 알고 있고, 여기 적힌 일을 대화에 일부러 꺼내거나 되풀이하지 마)\n' + v) if v else ''


def lore_items(cfg):
    """세계관 로어북: [([단어...], 내용)]. '[단어, 단어]' 한 줄 아래가 내용"""
    ws = {str(pc.get('_world') or '') for _, pc in GROUP} if GROUP else {str(cfg.get('_world') or '')}
    w = ws.pop() if len(ws) == 1 else ''
    out = []
    for ln in str((cfg.get('lore') or {}).get(w) or '').splitlines() if w else []:
        m = re.match(r'^\[([^\]]+)\]\s*$', ln)
        if m:
            out.append(([k.strip() for k in m.group(1).split(',') if len(k.strip()) > 1], []))
        elif out:
            out[-1][1].append(ln)
    return [(k, '\n'.join(v).strip()) for k, v in out if k and '\n'.join(v).strip()]


def lore_note(cfg, text, most=5, room=2200):
    """최근 대화에 나온 단어의 로어북 항목만. 뒤쪽(최근)에 나온 것부터"""
    text, hit = str(text or '').lower(), []
    for ks, body in lore_items(cfg):
        at = max(text.rfind(k.lower()) for k in ks)
        if at >= 0:
            hit.append((at, ks[0], body))
    out = []
    for _, k, body in sorted(hit, key=lambda x: -x[0])[:most]:
        t = f'[{k}]\n{names(cfg, body)}'
        if room - len(t) < 0:
            continue
        room -= len(t)
        out.append(t)
    if out:
        print(f'[로어북] {len(out)}개')
    return '# 세계관 사전 (방금 나온 말에 대한 배경 지식. 알고만 있고 설명하듯 읊지 마)\n' + '\n\n'.join(out) + '\n\n' if out else ''


def group_prompt(cfg):
    parts = []
    for m, pc in GROUP:
        block = [f'# {C(pc, "ai_name")}', names(pc, P(pc, 'character'))]
        if P(pc, 'examples'):
            block.append(names(pc, '말투 예시\n' + P(pc, 'examples')))
        if P(pc, 'rules'):
            block.append(names(pc, '절대 규칙\n' + P(pc, 'rules')))
        parts.append('\n'.join(block))
    if P(cfg, 'user'):
        parts.append(names(cfg, '{user}에 대해\n' + P(cfg, 'user')))
    if cfg.get('_persona'):
        parts.append(names(cfg, '{user}와(과)의 관계 (이 프로필 전용)\n' + (cfg.get('_rel') or '대화하면서 쌓인 것만. 설정에 없는 과거 인연이나 감정은 만들지 마.')))
    parts.append(ERA_NOTE.get(ERA, ERA_NOTE['2004']))
    if world_note(cfg):
        parts.append(world_note(cfg))
    who_list = ', '.join(C(pc, 'ai_name') for _, pc in GROUP)
    parts.append(names(cfg, f"형식 규칙\n- 지금은 단톡방 '{ROOM_NAME}'. {{user}}와(과) {who_list}이(가) 같이 있어. "
                            '위 설정에 1:1이라고 돼 있어도 지금은 단톡이야.\n'
                            '- 말풍선 하나에 한 줄. 줄마다 맨 앞에 보낸 사람 이름과 콜론을 붙여. 예) 이름: 메시지\n'
                            '- 행동 묘사(*…*, (웃음) 같은 괄호)는 쓰지 말고, 실제로 보낼 말만 써.\n'
                            '- 아래 [대화] 안의 [시각] 표시는 참고용이야. 답에는 시각을 붙이지 마.'))
    if OOC:
        parts.append(names(cfg, '{user}의 지시 (OOC · 대화 밖에서 남긴 지시. 여기에 대답하거나 언급하지 말고, 모든 답에 그대로 따를 것. 서로 겹치면 나중 것 우선)\n')
                     + '\n'.join(f'- {t}' for t in OOC))
    return '\n\n'.join(parts)


HOURS = {'십이': '열두', '십일': '열한', '십': '열', '일': '한', '이': '두', '삼': '세', '사': '네', '오': '다섯',
         '육': '여섯', '칠': '일곱', '팔': '여덟', '구': '아홉'}
HOUR_RE = re.compile(r'(?<![가-힣])(십이|십일|십|일|이|삼|사|오|육|칠|팔|구)(\s?)시(?=\s|$|[까에쯤반전부엔.,!?~])')


def fix_hours(t):
    """'칠 시' → '일곱 시' (시는 고유어로 읽음)"""
    return HOUR_RE.sub(lambda m: HOURS[m.group(1)] + m.group(2) + '시', t)


def nodot(t):
    """메신저처럼: 말풍선 끝 마침표 하나는 뗌 (... 이나 사진은 그대로)"""
    t = fix_hours(t)
    return t if VOICE_ONE.fullmatch(t) or PHOTO.fullmatch(t) or t.endswith('..') else re.sub(r'(?<=\S)\.$', '', t)


def group_bubbles(cfg, text):
    """'이름: 메시지' 줄 → [(인물 id, 메시지)]"""
    look = {}
    for m, pc in GROUP:
        n = C(pc, 'ai_name')
        look[n] = m
        if len(n) == 3:
            look[n[1:]] = m           # 서미르 → 미르
    limit = int(C(cfg, 'max_bubbles')) + 3
    out, last = [], (GROUP[0][0] if GROUP else 'main')
    text = PHOTO.sub(lambda mm: f'(사진: {mm.group(1).strip()})', clean(text))
    for line in re.split(r'\n+', text):
        line = line.strip()
        if not line:
            continue
        mm = re.match(r'^([^:：\s][^:：]{0,11}?)\s*[:：]\s*(.+)$', line)
        if mm and mm.group(1).strip() in look:
            last, line = look[mm.group(1).strip()], mm.group(2).strip()
        elif mm and not PHOTO.fullmatch(line) and not VOICE_ONE.fullmatch(line) and len(mm.group(1)) <= 6:
            continue                  # 모르는 이름 → 버림
        line = line.strip('"“”').strip()
        if line:
            out.append((last, nodot(line)))
    return out[:limit] or [(last, '…')]


def strip_main_rel(text):
    """다른 프로필로 대화할 땐 기본 프로필(메인 {user}) 전용 칸을 뺌: [{user}와의 관계], [관계 진행], [시대]"""
    out, skip = [], False
    for ln in str(text).split('\n'):
        h = re.match(r'^\s*\[(.+?)\]\s*$', ln)
        if h:
            name = h.group(1)
            skip = ('{user}' in name or '관계 진행' in name or name.strip() == '시대')
        if not skip:
            out.append(ln)
    return '\n'.join(out).strip()


def system_prompt(cfg):
    if GROUP:
        return group_prompt(cfg)
    parts = []
    for k, title in PROMPT_PARTS:
        v = P(cfg, k)
        if v and cfg.get('_persona') and not own_world(cfg):
            v = strip_main_rel(v)
        if v:
            if k == 'examples' and FACE and NOVEL:      # 현실방: 말투는 대사에만. 길이·형식은 현실방 문체 지침
                title = '말투 (현실방에선 큰따옴표 대사 안에서만 이 말투. 문단 길이, 서술, 형식은 현실방 문체 지침을 따름)'
            parts.append((names(cfg, title) + '\n' if title else '') + names(cfg, v))
    parts.append('시대: 지금은 요즘(현재)이다. 스마트폰 메신저를 쓰고 요즘 물건과 문화를 자연스럽게 안다.' if own_world(cfg) and ERA == 'now' else ERA_NOTE.get(ERA, ERA_NOTE['2004']))
    if world_note(cfg):
        parts.append(world_note(cfg))
    if FACE and not NOVEL:
        parts.append(names(cfg, '형식 규칙\n- 지금은 {ai}이(가) {user}와(과) 직접 만나서 같이 있어. 메신저가 아니야.\n'
                           '- 답은 딱 한 줄. 입으로 하는 말 한마디(따옴표 없이). 몸짓이 꼭 필요하면 그 줄 맨 앞에 *별표*로 짧게. 예: *그는 담배를 비벼 끈다* 왜.\n'
                           '- 몸짓은 누가 하는지 꼭 보이게 주어를 붙인 3인칭 현재형으로. 주어는 {ai} 이름이나 \'그\'(이름만 계속 반복하지 말고 섞어). {user}의 몸짓은 쓰지 마.\n'
                           '- 아래 [대화] 안의 [시각] 표시는 참고용이야. 답에는 시각을 붙이지 마.'))
    else:
        parts.append(names(cfg, '형식 규칙\n- 지금은 {ai}이(가) {user}와(과) 휴대폰 메신저로 대화하는 상황이야.\n'
                       '- 행동 묘사(*…*, (웃음) 같은 괄호)는 쓰지 말고, 실제로 보낼 말만 써.\n'
                       '- 아래 [대화] 안의 [시각] 표시는 참고용이야. 답에는 시각을 붙이지 마.'))
    if OOC:
        parts.append(names(cfg, '{user}의 지시 (OOC · 대화 밖에서 남긴 지시. 여기에 대답하거나 언급하지 말고, 모든 답에 그대로 따를 것. 서로 겹치면 나중 것 우선)\n')
                     + '\n'.join(f'- {t}' for t in OOC))
    return '\n\n'.join(parts)


# ---------------------------------------------------------------- Claude 호출 (모델 차례로)
USAGE = []                         # 이번 실행에서 쓴 토큰
USAGE_FILE = 'data/usage.json'


def gemini(model_list, system, prompt, max_tokens=4096, temperature=0.95, think_level='high', images=None, web=False):
    """이름은 템플릿 그대로 두고 Claude API 를 부름. 위 모델부터 써 보고, 모델 이름이 틀렸거나 막히면 다음 모델"""
    if os.environ.get('AI_MOCK'):       # 테스트용: 실제 호출 없이
        return os.environ['AI_MOCK'], 'mock'
    key = os.environ.get('ANTHROPIC_API_KEY', '').strip()
    if not key:
        sys.exit('ANTHROPIC_API_KEY 가 없어요. 저장소 Settings → Secrets and variables → Actions 에 넣어 주세요.')
    content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': m, 'data': d}} for m, d in images or []]
    content.append({'type': 'text', 'text': prompt})
    body = {'max_tokens': max_tokens, 'system': system, 'temperature': max(0.0, min(1.0, float(temperature))),
            'messages': [{'role': 'user', 'content': content}]}
    if web:                             # 인터넷 검색 (서버에서 Claude가 직접 찾아봄)
        body['tools'] = [{'type': 'web_search_20250305', 'name': 'web_search', 'max_uses': 3}]
    if think_level != 'off':           # 먼저 생각하고 답하게 (오타 해석 등)
        body['thinking'] = {'type': 'adaptive'}
        body['output_config'] = {'effort': think_level}
        body['max_tokens'] = max(max_tokens, 16000)
        body.pop('temperature', None)
    errors = []
    temp = body.get('temperature')
    base = dict(body)
    for model in model_list:
        body = dict(base, model=model)
        if re.search(r'-5-6$', model):      # 5.6부터 생각하기를 못 끔. 꺼 둔 일은 제일 얕게, 생각할 몫만큼 길이를 더 줌. temperature 는 안 받음
            body.pop('temperature', None)
            if think_level == 'off':
                body.update(thinking={'type': 'adaptive'}, output_config={'effort': 'low'}, max_tokens=max_tokens + 4000)
        elif temp is not None:
            body['temperature'] = temp
        for attempt in range(4):
            req = urllib.request.Request(
                'https://api.anthropic.com/v1/messages', data=json.dumps(body).encode(), method='POST',
                headers={'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01'})
            try:
                with urllib.request.urlopen(req, timeout=180) as r:
                    data = json.load(r)
                u = data.get('usage') or {}
                USAGE.append({'model': model, 'in': int(u.get('input_tokens') or 0), 'out': int(u.get('output_tokens') or 0),
                              'cr': int(u.get('cache_read_input_tokens') or 0), 'cw': int(u.get('cache_creation_input_tokens') or 0)})
                blocks = data.get('content') or []
                if data.get('stop_reason') == 'pause_turn' and web and attempt < 3:     # 검색이 길어져 멈춤 → 이어서
                    body['messages'] = [body['messages'][0], {'role': 'assistant', 'content': blocks}]
                    continue
                last = max([i for i, p in enumerate(blocks) if p.get('type') == 'web_search_tool_result'] or [-1])
                text = ''.join(p.get('text', '') for p in blocks[last + 1:] if p.get('type') == 'text').strip()      # 검색 뒤에 쓴 답만
                if not text:
                    text = ''.join(p.get('text', '') for p in blocks if p.get('type') == 'text').strip()
                if text:
                    print(f'[모델] {model}')
                    return text, model
                errors.append(f'{model}: 빈 응답 ({data.get("stop_reason")})')
                break
            except urllib.error.HTTPError as e:
                msg = e.read().decode(errors='replace')[:300]
                errors.append(f'{model}: HTTP {e.code} {msg}')
                if e.code == 400 and 'thinking' in body and any(w in msg for w in ('thinking', 'output_config', 'effort')):
                    body.pop('thinking', None); body.pop('output_config', None); body['max_tokens'] = max_tokens
                    continue                                 # 생각하기를 안 받으면 빼고 다시
                if e.code in (400, 403) and 'tools' in body and any(w in msg for w in ('web_search', 'tool', 'not enabled', 'permission')):
                    body.pop('tools', None); print('[검색 못 씀] 검색 없이 다시')
                    continue
                if e.code == 400 and 'temperature' in msg and 'temperature' in body:
                    del body['temperature']          # 이 모델은 temperature 를 안 받음 → 빼고 다시
                    continue
                if e.code in (429, 500, 529) and attempt < 2:
                    time.sleep(15 * (attempt + 1))      # 한도·과부하 → 잠깐 쉬고 다시
                    continue
                if e.code in (401, 403):
                    sys.exit('AI 호출 실패: API 키가 틀렸거나 막혔어요.\n' + '\n'.join(errors))
                break
            except Exception as e:
                errors.append(f'{model}: {type(e).__name__}')
                break
    sys.exit('AI 호출 실패\n' + '\n'.join(errors))


# ---------------------------------------------------------------- 저장소 읽기
def load_store():
    s = load(STORE, {}) or {}
    s.setdefault('chat', [])
    s.setdefault('letters', {})
    s.setdefault('memory', {'summary': '', 'upto': ''})
    OOC[:] = [m.strip() for r in s['chat'] if r.get('from') == 'me'
              for m in OOC_RE.findall(str(r.get('text') or '')) if m.strip()]
    view = []                       # AI 에게 보여 줄 땐 OOC 를 뺀 대화 (지시만 있던 메시지는 없는 걸로)
    for r in s['chat']:
        if r.get('hid'):
            continue                # 다시 답하기로 넘겨 둔 이전 답
        t = re.sub(r'[ \t]{2,}', ' ', OOC_RE.sub(' ', str(r.get('text') or ''))).strip()
        if r.get('from') == 'me' and not t and not r.get('img') and not any(r.get(k) for k in ('skip', 'cont', 'regen', 'money', 'omok', 'ark', 'sticker', 'callStart', 'callEnd', 'sceneEnd', 'sceneStart')):
            continue
        view.append(dict(r, text=t))
    s['view'] = view
    return s


def who(cfg, r):
    if r.get('from') == 'ai' and r.get('who') and GROUP:
        for m, pc in GROUP:
            if m == r['who']:
                return C(pc, 'ai_name')
    return C(cfg, 'ai_name') if r['from'] == 'ai' else C(cfg, 'user_name')


def omok_desc(om, u, a):
    """오목 결과 카드 → 한 줄 설명 (u: 사용자 이름, a: 캐릭터를 부르는 말)"""
    def num(k):
        try:
            return max(0, int(om.get(k) or 0))
        except (TypeError, ValueError):
            return 0
    res = om.get('res')
    out = [f"{u} 승" if res == 'win' else f"{a} 승" if res == 'lose' else '무승부', f"{num('n')}수", f"선(흑)은 {u if om.get('first') == 'me' else a}"]
    if res in ('win', 'lose'):
        if om.get('dir') in ('가로', '세로', '대각선'):
            out.append(f"{om['dir']} 다섯으로 끝남")
        if 1 <= num('lmax') <= 4:
            lo = om.get('lopen')
            out.append(f"진 쪽은 {num('lmax')}개까지 이음" + (' (그 줄은 양 끝이 다 막혀서 더 못 감)' if lo == 0 else ' (그 줄 끝이 비어 있었지만 이긴 쪽이 먼저 다섯을 만듦)' if lo in (1, 2) and num('lmax') >= 3 else ''))
    if num('undo'):
        out.append(f"{u}이(가) {num('undo')}번 무름")
    rec = om.get('rec')
    if isinstance(rec, list) and len(rec) == 3 and all(isinstance(x, int) for x in rec) and sum(rec) > 1:
        out.append(f"이 방 전적은 {u} 기준 {rec[0]}승 {rec[1]}패" + (f" {rec[2]}무" if rec[2] else ''))
    return fix_josa(' · '.join(out))


def history(store, cfg, n=None, days=None):
    n = n or int(C(cfg, 'history'))
    days = days if days is not None else float(C(cfg, 'history_days'))
    cut = (now() - timedelta(days=days)).isoformat()
    rows = [r for r in store['view'] if r['at'] >= cut][-n:]
    if FACE:                        # 현실방: 끝낸 장면 뒤부터만 (앞 장면은 기억으로)
        ends = [i for i, r in enumerate(store['view']) if r.get('sceneEnd')]
        if ends:
            after = store['view'][ends[-1] + 1:]
            rows = [r for r in rows if r['at'] > store['view'][ends[-1]]['at']] if after else []
            if not rows and after:
                rows = after[-n:]
    if not rows:                    # 며칠 쉬었다 와도 마지막 몇 마디는 보이게
        rows = store['view'][-6:]

    def line(r):
        if r.get('regen'):
            return None
        if r.get('ring'):
            return '--- (네가 전화를 걺) ---'
        if r.get('callStart'):
            if r.get('incoming'):
                return fix_josa(f"--- ({who(cfg, r)}이(가) 네 전화를 받음) ---")
            return fix_josa(f"--- ({who(cfg, r)}이(가) 전화를 걺) ---") if r.get('from') == 'me' else '--- (전화 옴) ---'
        if r.get('callEnd'):
            sec = int((r['callEnd'] or {}).get('sec') or 0)
            if (r['callEnd'] or {}).get('missed'):
                return fix_josa(f"--- ({C(cfg, 'user_name')}이(가) 네 전화를 안 받음) ---")
            return f"--- (통화 끝 · {sec // 60}분 {sec % 60}초) ---" if sec else '--- (통화 안 됨) ---'
        if r.get('sceneStart'):
            return '--- (새 장면 시작) ---'
        if r.get('ark'):
            return f"--- ({ark_line(r['ark'], cfg)}) ---"
        if r.get('cont'):
            return f"--- (이어서 진행: {r.get('contLabel') or r['cont']}) ---"
        if r.get('skip'):
            return f"--- (시간 건너뜀: {r['skip']}) ---"
        t = f"[{r['at'][5:16].replace('T', ' ')}] {who(cfg, r)}{' (통화)' if r.get('call') else ''}: "
        if r.get('from') == 'me' and r.get('ig') and ('igStory' in r or 'igPost' in r):        # 인스타 스토리 · 게시물을 인용해서 보낸 말
            ref = ' / '.join(x for x in [r.get('igDesc') or '', r.get('igStory') or r.get('igPost') or ''] if x)
            t += f"(↪ 네가 인스타에 올린 {'스토리' if 'igStory' in r else '게시물'}[{clip(ref, 120) or '사진'}]를 보고 거기에 답장) "
        if r.get('reply'):
            rp = r['reply']
            t += f"(↪ {rp.get('who')}의 '{clip(rp.get('text') or '', 40)}'에 답장) "
        if r.get('money'):
            mo = r['money']
            return t + f"(송금 {int(mo.get('amt') or 0):,}원{' · ' + mo['memo'] if mo.get('memo') else ''}{' · 받음' if mo.get('got') else ''})"
        if r.get('omok'):
            return t + f"(둘이 오목 한 판을 뒀고 그 결과를 보냄: {omok_desc(r['omok'], who(cfg, r), C(cfg, 'ai_name'))})"
        if r.get('sticker'):
            t += f"(이모티콘: {sticker_name(r['sticker'])}) "
            if not r.get('text'):
                return t.rstrip()
        if r.get('img'):
            return t + f"(사진을 보냄{' — 아래 첨부' if r.get('_new') else ''}) {r.get('caption') or r.get('text') or ''}".rstrip()
        if r.get('sz'):
            t += '(크게) ' if r['sz'] == 'big' else '(작게) '
        return t + r['text']

    me_row = next((x for x in rows if x.get('from') == 'me'), None)
    me_name = who(cfg, me_row) if me_row else C(cfg, 'user_name')

    def tap(r, x):                  # 말풍선에 달린 공감 (탭백): 누가 달았는지까지 보이게
        em = r.get('react') or ('❤️' if r.get('fav') else '')
        if not em or x.startswith('---'):
            return x
        if r.get('from') == 'me':
            return x + f" (이 말에 {em} 공감이 달림)"
        return x + fix_josa(f" ({me_name}이(가) 이 말에 {em} 공감을 닮. 읽고 넘겼다는 뜻. 이걸 꺼낼지 말지는 네 기분대로)")
    return '\n'.join(tap(r, x) for r, x in ((r, line(r)) for r in rows) if x)


def room_pid(cfg):
    """지금 1:1 방의 상대 id (단톡이면 None)"""
    if GROUP:
        return None
    r = ROOM or 'main'
    if r == 'main':
        return 'main'
    if r.endswith('-now'):
        return r[:-4]
    g = next((x for x in (cfg.get('rooms') or ROOMS_DEF) if x.get('id') == r), None)
    return (g.get('members') or [r])[0] if g else r


def one_rooms(cfg, pid):
    """그 사람과의 1:1 방들: (방 id, 시대, 대면인지)"""
    out = [('main' if pid == 'main' else pid, '2004', False), (f'{pid}-now', 'now', False)]
    for g in (cfg.get('rooms') or ROOMS_DEF):
        if (g.get('members') or []) == [pid]:
            out.append((g['id'], 'now' if g.get('era') == 'now' else '2004', bool(g.get('face'))))
    return out


def hidden(cfg, pid):
    """숨긴 친구: 먼저 톡 · DM 안 보냄"""
    return bool((cfg.get('friend_hide') or {}).get(pid))


def talk_pids(cfg):
    """먼저 말 걸 수 있는 사람들"""
    people = cfg.get('people') or {}
    rest = [k for k in dict.fromkeys(list(PEOPLE_DEF) + list(people)) if not (people.get(k) or {}).get('removed')]
    return [k for k in ['main'] + rest if not hidden(cfg, k)]


def talk_room(cfg, pid):
    """그 사람과 제일 최근에 얘기한 1:1 문자방 (시대 · 새로 만든 방 안 가림). 나간 방은 뺌"""
    best, at = ('main' if pid == 'main' else ''), ''
    for rid, _, face in one_rooms(cfg, pid):
        if face:
            continue
        ch = (load('data/chat.json' if rid == 'main' else f'data/rooms/{rid}.json', None) or {}).get('chat') or []
        la = str(ch[-1].get('at') or '') if ch else ''
        if la and la > at and la > str((cfg.get('room_left') or {}).get(rid) or ''):
            best, at = rid, la
    return best


def dm_room(cfg, pid, pers, now=True):
    """홈피 · 인스타 보고 말 걸 방: 그 프로필로 그 사람과 쓰던 1:1 방 먼저. (방 id, 이미 있는지). 보낼 데가 없으면 (None, False)"""
    if hidden(cfg, pid):          # 숨긴 친구는 DM · 카톡 안 보냄 (공감 · 댓글은 그대로)
        return None, False
    ids = {g.get('id') for g in cfg.get('rooms') or []}
    cands = []
    for rid, era, face in one_rooms(cfg, pid):
        if not face and (rid in ids or rid in ('main', pid)) and persona_of(cfg, rid) == pers and rid not in [c[0] for c in cands]:
            cands.append((rid, era))
    want = 'now' if now else '2004'
    for rid, era in cands:
        if era == want:
            return rid, True
    if pers and cands:          # 그 프로필로 쓰는 방이 다른 시대 것뿐이면 거기로 (새 방을 또 파지 않음)
        return cands[0][0], True
    rid = f'{pid}-now'
    if now and rid in ids:          # 그 방은 다른 프로필이 쓰는 중: 이 프로필 방을 따로
        rid = re.sub(r'[^a-z0-9_-]', '', f"{pid}-now-{pers or 'me'}".lower())[:40]
    if now and rid not in ids:
        return rid, False
    return None, False


PAIR_LAST = ['']
PAIR_END = [False]


def paired_recent(cfg, n=14):
    """짝인 방(문자방 ↔ 현실방)의 최근 대화: 같은 이야기로 이어지게"""
    if GROUP:
        return ''
    me, pid, best = persona_of(cfg, ROOM), room_pid(cfg), None
    rs = cfg.get('rooms') or []
    g0 = next((x for x in rs if x.get('id') == ROOM), None) or {}
    linked = ({g0['pair']} if FACE and g0.get('pair') else {x.get('id') for x in rs if x.get('face') and x.get('pair') == (ROOM or 'main')} if not FACE else set())        # 직접 이어 둔 짝이 있으면 그 방만
    ids0 = {x.get('id') for x in rs}
    opp = list(dict.fromkeys(rid for rid, era, face in one_rooms(cfg, pid) if face != FACE and era == ERA and rid != (ROOM or 'main') and (rid in ids0 or (not face and ERA != 'now'))))
    lone = set(opp) if len(opp) == 1 else set()        # 짝이 될 방이 하나뿐이면 프로필이 달라도 그 방
    for rid, era, face in one_rooms(cfg, pid):
        if rid == (ROOM or 'main') or face == FACE:
            continue
        if (rid not in linked) if linked else (era != ERA or (persona_of(cfg, rid) != me and rid not in lone)):
            continue
        try:
            st = load('data/chat.json' if rid == 'main' else f'data/rooms/{rid}.json', None) or {}
        except Exception:
            continue
        allr = st.get('chat') or []
        rows = [r for r in allr if r.get('from') in ('me', 'ai') and (r.get('text') or '').strip() and not r.get('call') and not r.get('regen')]
        ended = bool(allr) and bool(allr[-1].get('sceneEnd'))
        if rows and (not best or rows[-1]['at'] > best[-1]['at']):
            best = rows
            PAIR_END[0] = ended
    if not best:
        PAIR_LAST[0] = ''
        return ''
    PAIR_LAST[0] = best[-1]['at']
    lines = []
    for r in best[-n:]:
        t = re.sub(r'\s+', ' ', r['text']).strip()
        lines.append(f"[{r['at'][5:16].replace('T', ' ')}] {who(cfg, r)}: {clip(t, 260)}")
    return '\n'.join(lines)


AFF_ST = ['남', '아는 사이', '편한 사이', '신경 쓰이는 사이', '마음을 인정한 사이', '연인']      # 가까운 정도: 여섯 칸
LAST_AFFN = None     # 직전 칸 (last_aff가 같이 찾아 둠)


def aff_stage(r):
    """그 말풍선에 적힌 칸(0~5). 예전에 잠깐 쓰던 0~100 숫자는 칸으로 바꿔 읽음"""
    if isinstance(r.get('affs'), int):
        return max(0, min(5, r['affs']))
    if isinstance(r.get('affn'), int):
        return max(0, min(5, round(r['affn'] / 20)))
    return None


def last_aff(store, cfg):
    """지금 {user}를 어떻게 보는지(호감 한 줄): 이 방이랑 짝인 방(문자방 ↔ 현실방) 중 제일 최근 것"""
    if GROUP:
        return ''
    global LAST_AFFN
    best = max(((r['at'], r['aff'], aff_stage(r)) for r in store['view'] if r.get('aff')), key=lambda t: t[0], default=('', '', None))
    me, pid = persona_of(cfg, ROOM), room_pid(cfg)
    for rid, era, face in one_rooms(cfg, pid):
        if rid == (ROOM or 'main') or era != ERA or persona_of(cfg, rid) != me:
            continue
        try:
            st = load('data/chat.json' if rid == 'main' else f'data/rooms/{rid}.json', None) or {}
        except Exception:
            continue
        for r in reversed(st.get('chat') or []):
            if r.get('aff'):
                if r['at'] > best[0]:
                    best = (r['at'], r['aff'], aff_stage(r))
                break
    LAST_AFFN = best[2] if isinstance(best[2], int) else None
    return best[1]


GUIDE = {'손 잡기': (4, 10), '이마 맞대기': (8, 16), '안기': (12, 24), '입맞춤': (20, 36)}      # 가이딩: 접촉마다 내려가는 폭


def ark_line(k, cfg):
    u, a = C(cfg, 'user_name'), C(cfg, 'ai_name')
    w = k.get('k')
    if w == 'check':
        return f"정기 검진 결과지가 나옴: 수치 {k.get('n')}%" + (f", 둘의 동기화율 {k['sync']}%" if k.get('sync') not in (None, '') else '') + f", 담당자 소견 '{k.get('note') or ''}'"
    if w == 'call':
        return fix_josa(f"{a} 수치 {k.get('n')}%. 중앙 관리국이 전속 가이드 {u}에게 긴급 호출을 보냄. {a}은(는) 비상 안정화실로 옮겨지는 중")
    if w == 'ward':
        return fix_josa(f"{a}은(는) 제압당해 비상 안정화실(흰 조명, 무음, 능력 억제 벽, 구속 장치)에 묶여 있음. 거기로 {u}이(가) 들어옴")
    return fix_josa(f"{a}이(가) 임무에 투입됨" if w == 'out' else f"{a}이(가) 임무 중에 폭주하기 시작해서 제압당함" if w == 'back' and k.get('bad') else f"{a}이(가) 임무를 마치고 돌아옴" if w == 'back' else
                    f"{u}이(가) {a}을(를) 가이딩함: {k.get('t') or '손 잡기'}" if w == 'guide' else f"{a}의 수치가 치솟아 폭주 직전까지 감")


def same_rooms(store, cfg):
    """같은 프로필로 그 사람과 쓰는 방들(문자 · 현실)의 대화 목록"""
    me, pid, here = persona_of(cfg, ROOM), room_pid(cfg), ROOM or 'main'
    rows = [store['view']]
    for rid, _, _ in one_rooms(cfg, pid):
        if rid != here and persona_of(cfg, rid) == me:
            try:
                rows.append((load('data/chat.json' if rid == 'main' else f'data/rooms/{rid}.json', None) or {}).get('chat') or [])
            except Exception:
                continue
    return rows


def last_mt(store, cfg):
    """캐릭터에 정해 둔 수치(예: 가이딩 필요 수치)의 지금 값: 그 방들 중 제일 최근 것. (값, 적힌 시각)"""
    best = ('', None)
    for ch in same_rooms(store, cfg):
        for r in reversed(ch):
            if isinstance(r.get('mt'), int) and not r.get('hid'):
                if str(r.get('at') or '') > best[0]:
                    best = (str(r['at']), r['mt'])
                break
    return best[1], best[0]


def ark_away(rows):
    """임무 나가 있으면 그 기록, 아니면 None"""
    last = None
    for ch in rows:
        for r in reversed(ch):
            if (r.get('ark') or {}).get('k') in ('out', 'back') and not r.get('hid'):
                if not last or str(r.get('at') or '') > str(last.get('at') or ''):
                    last = r
                break
    return last if last and last['ark']['k'] == 'out' else None


def ark_can_go(store, cfg):
    """캐릭터가 스스로 임무 나가도 되는 때: 문자방, 임무 중 아님, 수치 80 미만, 지난 임무에서 1시간 반 넘게 지남"""
    if FACE or not own_world(cfg) or not str(cfg.get('mt_name') or '').strip():
        return False
    rows = same_rooms(store, cfg)
    if ark_away(rows) or (last_mt(store, cfg)[0] or 0) >= 80:
        return False
    last = max([str(r.get('at') or '') for ch in rows for r in ch if (r.get('ark') or {}).get('k') in ('out', 'back', 'burst', 'ward')] or [''])
    gap = mins(last, stamp()) if last else None
    return gap is None or gap >= 90


def ark_go(store, cfg, model, mt=None):
    """스스로 나간 임무 기록. 12~40분 뒤 돌아오고, 수치가 높을수록 도중에 폭주하기 쉬움"""
    n = mt if mt is not None else (last_mt(store, cfg)[0] or 0)
    k = {'k': 'out', 'until': (now() + timedelta(minutes=random.uniform(12, 40))).isoformat(timespec='seconds')}
    if random.random() < .12 + n * .006:
        k['bad'] = True
    return {'id': new_id('a'), 'from': 'ai', 'text': '', 'at': stamp(), 'model': model, 'ark': k}


def ark_over(r):
    try:
        return datetime.fromisoformat(r['ark']['until']) <= now()
    except (KeyError, TypeError, ValueError):
        return True


def ark_event(store, cfg, was):
    """이번에 답할 것 중 세계관 버튼으로 생긴 일: (프롬프트에 넣을 말, 수치 아래, 수치 위). 없으면 None"""
    if GROUP or not str(cfg.get('mt_name') or '').strip():
        return None
    upto = store.get('answered_upto') or ''
    ev = [r['ark'] for r in store['view'] if r.get('from') == 'me' and r.get('ark') and r['at'] > upto]
    was = 20 if was is None else was
    if ev:
        k, kinds = ev[-1], [x.get('k') for x in ev]
        if k.get('k') == 'out':
            return ('방금 임무에 투입됐어. 너는 지금 바로 나가. 나가면서 짧게 한두 마디만. 언제 오는지 장담하지 마.', was, was + 4)
        if k.get('k') == 'back' and k.get('bad'):
            return ('임무 중에 일이 틀어져서 능력을 한계까지 썼고, 현장에서 폭주하기 시작했어. 제압팀이 막 도착해서 너를 누르고 있어. 정신이 끊기기 직전에 겨우 보내는 톡이야. '
                    '설정에 적힌 폭주 징조 그대로, 말이 끊기거나 엉키고 아주 짧게 한두 마디. 상황을 차분하게 설명하지 마. 돌아왔다고 하지 마.', max(84, was), max(95, was))
        if k.get('k') == 'back':
            lo = was + 10
            return ('임무가 끝나고 방금 돌아왔어. 이번엔 네가 먼저 연락하는 거야. 능력을 크게 써서 수치가 많이 올랐고 지쳐 있어. 가볍게 다쳤을 수도 있어. '
                    '무슨 임무였는지는 세계관에 맞게 정하되 보고하듯 늘어놓지 말고 네 성격대로 툭. 괜찮은 척하는 성격이면 그렇게.', lo, lo + 15)
        if k.get('k') == 'burst':
            return ('수치가 한꺼번에 치솟아 폭주 직전이야. 설정에 적힌 폭주 징조와 상태 그대로 굴어. 말이 거의 안 나오거나 상대를 못 알아볼 수 있어.', 95, 99)
        if k.get('k') == 'ward':
            u = C(cfg, 'user_name')
            return (fix_josa(f"수치가 80을 넘어서 S급 센티넬들한테 제압돼 비상 안정화실로 옮겨졌어. 차가운 흰 조명에 소리 하나 없고, 벽이 능력을 눌러서 힘이 안 나와. 구속 장치에 묶여 있고, 벽에는 전에 누가 남긴 그을음이랑 흠집이 있어. 방금 {u}이(가) 들어왔어. "
                             f"이런 꼴로 가이딩받는 게 수치스러워서 처음엔 거부하거나 밀어내려 해. 아픈 거랑 창피한 게 같이 보이게. 그래도 {u}을(를) 다치게 하진 않아. 아직 가이딩은 시작 안 했어."), max(80, was), max(80, was) + 3)
        if k.get('k') == 'check':
            return (f"방금 정기 검진 결과지가 너랑 {C(cfg, 'user_name')}한테 같이 왔어. {ark_line(k, cfg)}. 그 결과지를 본 네 반응을 보여 줘. 숫자를 그대로 읊지는 마.", was, was + 1)
        a, b = 0, 0
        for x in ev:
            if x.get('k') == 'guide':
                g = GUIDE.get(x.get('t'), (4, 10)); a += g[0]; b += g[1]
        names_ = ', '.join(x.get('t') or '' for x in ev if x.get('k') == 'guide')
        return (fix_josa(f"방금 {C(cfg, 'user_name')}이(가) 먼저 다가와 가이딩을 했어 ({names_}). 닿은 순간부터 수치가 내려가고 머리가 맑아지는 걸 느껴. 그 감각이랑 네 반응을 보여 줘."), was - b, was - a)
    if ark_away(same_rooms(store, cfg)):
        return ('너는 지금 임무 현장에 나가 있어. 답은 틈날 때 아주 짧게 한 마디. 자세한 상황은 말하지 마.', was, was + 6)
    return None


def mt_note(store, cfg):
    nm = str(cfg.get('mt_name') or '').strip()
    if GROUP or not nm:
        return ''
    v, at = last_mt(store, cfg)
    an = C(cfg, 'ai_name')
    rule = names(cfg, str(cfg.get('mt_rule') or '').strip())
    ev = ark_event(store, cfg, v)
    return (f"\n\n# {nm} ({an}의 지금 상태, 0~100)\n" + (f"직전: {v} ({say_gap(mins(at, stamp())).replace(' 만에', '')} 전)\n" if v is not None else '직전: 아직 없음. 지금 상황에 맞는 값으로 시작해.\n') +
            (rule + '\n' if rule else '') +
            f"- 답 맨 끝에 <수치>숫자</수치> 를 붙여. 이번 답까지 일어난 일을 반영한 값이야. 예: <수치>34</수치>\n" +
            (f"- 지금 상황: {ev[0]}\n- 이번 값은 {max(0, min(100, ev[1]))}~{max(0, min(100, ev[2]))} 사이에서 골라.\n" if ev else
             "- 대개 0~3씩만 움직여. 크게 바뀌는 건 그럴 만한 일이 실제로 있었을 때만.\n") +
            ('' if FACE or ev else '- 지금은 떨어져서 연락하는 중이라, 직접 만나야 되는 일로는 안 바뀌어.\n') +
            f"- 값에 맞게 몸 상태랑 말투에 티가 나게. 숫자를 매번 말로 꺼내지는 마.")


def mem_host(cfg):
    """현실방이면 기억은 짝인 문자방 것을 같이 씀 (그 파일 경로)"""
    if GROUP or not FACE:
        return None
    me, pid = persona_of(cfg, ROOM), room_pid(cfg)
    g = next((x for x in cfg.get('rooms') or [] if x.get('id') == ROOM), None) or {}
    if g.get('pair') and re.fullmatch(r'[a-z0-9_-]{1,40}', str(g['pair'])) and any(rid == g['pair'] and not face for rid, _, face in one_rooms(cfg, pid)):      # 이어 둔 문자방
        return 'data/chat.json' if g['pair'] == 'main' else f"data/rooms/{g['pair']}.json"
    ids = {x.get('id') for x in cfg.get('rooms') or []}
    for rid, era, face in one_rooms(cfg, pid):
        if not face and era == ERA and persona_of(cfg, rid) == me:
            return 'data/chat.json' if rid == 'main' else f'data/rooms/{rid}.json'
    only = list(dict.fromkeys(rid for rid, era, face in one_rooms(cfg, pid) if not face and era == ERA and (rid in ids or ERA != 'now')))
    if len(only) == 1:          # 그 사람과 쓰는 문자방이 하나뿐이면 프로필이 달라도 그 방
        return 'data/chat.json' if only[0] == 'main' else f'data/rooms/{only[0]}.json'
    return None


def other_memory(cfg):
    """다른 방에서 쌓인 기억: 단톡에선 각자 갠톡 기억, 갠톡에선 같이 있는 단톡 기억"""
    u = C(cfg, 'user_name')
    out = []
    def summ(path):
        try:
            st = load(path, None) or {}
        except Exception:
            return ''
        return ((st.get('memory') or {}).get('summary') or '').strip()
    me = persona_of(cfg, ROOM)
    if GROUP:
        for m, pc in GROUP:
            if persona_of(cfg, m) != me:
                continue                      # 다른 프로필로 나눈 얘기는 섞지 않음
            t = summ('data/chat.json' if m == 'main' else f'data/rooms/{m}.json')
            if t:
                out.append(fix_josa(f"## {C(pc, 'ai_name')}이(가) {u}이랑(랑) 따로 나눈 것 ({C(pc, 'ai_name')}만 알아. 다른 사람은 모르니까 함부로 꺼내지 마)\n{clip(t, 700)}"))
    else:
        pid = room_pid(cfg)
        # 문자방 ↔ 현실방은 기억 하나를 같이 씀 (따로 붙일 것 없음)
        for rid, era, face in ([] if True else one_rooms(cfg, pid)):
            if rid == ROOM or (rid == 'main' and not ROOM) or era != ERA or face == FACE or persona_of(cfg, rid) != me:
                continue
            t = summ('data/chat.json' if rid == 'main' else f'data/rooms/{rid}.json')
            if t:
                out.append(fix_josa(f"## {'문자로 나눈 것' if FACE else '직접 만나서 있었던 일'}\n{clip(t, 700)}"))
        for g in (cfg.get('rooms') or ROOMS_DEF):
            mem = g.get('members') or []
            if len(mem) > 1 and pid in mem and g.get('id') != ROOM and persona_of(cfg, g.get('id')) == me:
                t = summ(f"data/rooms/{g['id']}.json")
                if t:
                    out.append(f"## 단톡방 '{g.get('name') or g['id']}'에서 있었던 것\n{clip(t, 500)}")
    return '\n\n'.join(out)


def memory(store):
    return store['memory'].get('summary') or '(아직 없음)'


# ---------------------------------------------------------------- 답을 말풍선으로
PHOTO = re.compile(r'\(\s*사진\s*[:：]\s*([^()]+?)\s*\)')
PHOTO_RULE = ('- 아주 가끔(대화 여러 번에 한 번 정도), 상황에 어울릴 때만 사진을 보낼 수 있어. '
              '그때는 말풍선 하나를 통째로 (사진: 무엇을 찍은 사진인지 짧은 설명) 형식으로 써. 괄호는 사진에만 써.')
SENT_END = re.compile(r'(?<=[.!?…~])\s+(?=\S)')


def clean(text, keep=False):
    text = voice_fix(text)
    if not keep:          # 메신저 방: 행동 지문(*…*)은 뺌. 통화는 그대로 둠
        text = re.sub(r'\*[^*\n]+\*', '', text)
    lines = []
    for l in text.split('\n'):
        t = l.strip()
        if re.fullmatch(r'\([^()]*\)', t) and not VOICE_ONE.fullmatch(t) and not PHOTO.fullmatch(t) and not MONEY_RE.match(t) and not STICKER_RE.fullmatch(t):
            continue
        t = re.sub(r'^\[[0-9: \-]+\]\s*', '', t)                      # [11-28 14:30] 같은 시각 표시
        lines.append(t)
    return '\n'.join(lines).strip()


VOICE = re.compile(r'\(\s*음성\s*메시지\s*[:：]\s*((?:[^()]|\([^()\n]*\))+?)\s*\)')
VOICE_ONE = re.compile(r'\(음성메시지: [^()\n]+\)')
OUT_RE = re.compile(r'^\s*\(\s*임무\s*(?:투입|출동|나감)?\s*\)\s*$', re.M)


def voice_fix(text):
    """음성메시지는 한 줄에 하나로: (음성메시지: 목소리 느낌 · 한 말). 안에 든 괄호 · 별표 · 줄바꿈은 풀어 줌"""
    def one(m):
        b = re.sub(r'\s+', ' ', m.group(1)).strip()
        mm = re.match(r'^(?:\(([^()]*)\)|\*([^*]*)\*)\s*·?\s*(.+)$', b)
        if mm:
            b = f"{(mm.group(1) or mm.group(2) or '').strip()} · {mm.group(3)}"
        b = re.sub(r'\s*\([^()]*\)|\*[^*]*\*', '', b)
        b = re.sub(r'[()*"“”]', '', b).strip(' ·')
        return f'\n(음성메시지: {b})\n' if b else ''
    return VOICE.sub(one, text or '')


def solo(p):
    return bool(VOICE_ONE.fullmatch(p) or PHOTO.fullmatch(p) or MONEY_RE.match(p) or STICKER_RE.fullmatch(p))


CARE_RE = re.compile(r'데리러|데리고 갈|마중|기다릴게|기다려줄|기다리고 있|밥은?\s*먹|밥 먹었|조심해서|걱정|챙겨|나와 있|태워다|바래다|데려다|집에 갈 때 말')


# 통화 배경 소리
AMBS = ['실내', '방 안 조용', '길거리', '밤길', '차 안', '버스 안', '지하철', '옥상 바람', '비 오는 밖', '바닷가', '공원', '카페', '시끄러운 술자리', '노래방', '편의점', '부엌', '도서관', '강의실', 'PC방']
RING_RE = re.compile(r'^\s*\(\s*전화\s*(?:걸기|걺|검|건다)?\s*\)\s*$', re.M)
HANG_RE = re.compile(r'\(\s*(?:전화\s*)?끊(?:음|는다|김|어버림)\s*\)\s*')
AMB_RE = re.compile(r'\(\s*배경\s*[:：]\s*([^()]+?)\s*\)\s*')


# ---------------------------------------------------------------- 이모티콘
STICKER_RE = re.compile(r'\(\s*이모티콘\s*[:：]\s*([^()]+?)\s*\)')
_STK = None


def stickers():
    global _STK
    if _STK is None:
        _STK = []        # 기본 이모티콘은 없앰: 내가 넣은 것만
        mine = (load('data/stickers.json', None) or {}).get('items') or []      # 내가 넣은 이모티콘
        _STK = _STK + [{'id': x['id'], 'name': x['name'], 'use': x.get('use', '')} for x in mine if x.get('name') and not x.get('removed')]
    return _STK


GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-flash-latest']


def gemini_vision(prompt, img, mime='image/png'):
    """Google Gemini (무료 키) 로 그림 한 장 보고 JSON 답 받기"""
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key:
        print('[이모티콘] GEMINI_API_KEY 가 없어요')
        return None
    body = {'contents': [{'parts': [{'text': prompt}, {'inline_data': {'mime_type': mime, 'data': base64.b64encode(img).decode()}}]}],
            'generationConfig': {'responseMimeType': 'application/json', 'temperature': 0.4}}
    for m in GEMINI_MODELS:
        req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent', data=json.dumps(body).encode(), method='POST',
                                     headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.loads(r.read().decode())
            t = ''.join(p.get('text', '') for p in ((d.get('candidates') or [{}])[0].get('content') or {}).get('parts') or [])
            return json.loads(re.sub(r'^```(?:json)?|```$', '', t.strip()).strip())
        except urllib.error.HTTPError as e:
            print(f'[이모티콘] {m}: HTTP {e.code} {e.read()[:200]!r}')
            if e.code in (400, 401, 403):
                if e.code != 400:
                    return None
        except Exception as e:
            print(f'[이모티콘] {m}: {type(e).__name__}')
    return None


def gemini_vision_many(prompt, imgs):
    """그림 여러 장 한 번에 (무료 키는 분당 요청 수가 적어서)"""
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key:
        print('[이모티콘] GEMINI_API_KEY 가 없어요')
        return None
    parts = [{'text': prompt}]
    for i, (raw, mime) in enumerate(imgs):
        parts += [{'text': f'[{i + 1}번]'}, {'inline_data': {'mime_type': mime, 'data': base64.b64encode(raw).decode()}}]
    body = {'contents': [{'parts': parts}], 'generationConfig': {'responseMimeType': 'application/json', 'temperature': 0.4}}
    for m in GEMINI_MODELS:
        for attempt in range(2):
            req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent', data=json.dumps(body).encode(), method='POST',
                                         headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
            try:
                with urllib.request.urlopen(req, timeout=90) as r:
                    d = json.loads(r.read().decode())
                t = ''.join(p.get('text', '') for p in ((d.get('candidates') or [{}])[0].get('content') or {}).get('parts') or [])
                return json.loads(re.sub(r'^```(?:json)?|```$', '', t.strip()).strip())
            except urllib.error.HTTPError as e:
                print(f'[이모티콘] {m}: HTTP {e.code} {e.read()[:200]!r}')
                if e.code == 429 and attempt == 0:
                    time.sleep(25)
                    continue
                if e.code in (401, 403):
                    return None
                break
            except Exception as e:
                print(f'[이모티콘] {m}: {type(e).__name__}')
                break
    return None


GEMINI_FREE_OFF = []        # 이번 실행에서 무료 한도에 걸리면 나머지는 바로 Claude로


def gemini_free(system, prompt, temperature=0.9, images=None):
    """Google Gemini 무료 키로 글 받기. 키가 없거나 한도에 걸리면 None (부른 쪽이 Claude로 대신)"""
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key or GEMINI_FREE_OFF:
        return None
    parts = [{'inline_data': {'mime_type': m, 'data': d}} for m, d in images or []] + [{'text': prompt}]
    for m in GEMINI_MODELS:
        gc = {'temperature': max(0.0, min(2.0, float(temperature))), 'maxOutputTokens': 1200}
        if m.startswith('gemini-2.5'):
            gc['thinkingConfig'] = {'thinkingBudget': 0}
        body = {'systemInstruction': {'parts': [{'text': system}]}, 'contents': [{'role': 'user', 'parts': parts}], 'generationConfig': gc}
        req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent', data=json.dumps(body).encode(), method='POST',
                                     headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.loads(r.read().decode())
            t = ''.join(p.get('text', '') for p in ((d.get('candidates') or [{}])[0].get('content') or {}).get('parts') or []).strip()
            if t:
                print(f'[무료] {m}')
                return t
        except urllib.error.HTTPError as e:
            print(f'[무료] {m}: HTTP {e.code} {e.read()[:160]!r}')
            if e.code in (401, 403):
                GEMINI_FREE_OFF.append(1)
                return None
        except Exception as e:
            print(f'[무료] {m}: {type(e).__name__}')
    GEMINI_FREE_OFF.append(1)        # 다 막혔으면 이번 실행 동안은 안 부름
    return None


def make_stickers():
    """이름 없는 내 이모티콘에 이름 · 쓸 때 붙이기 (8장씩 묶어서, 한 번 돌 때 최대 12묶음)"""
    items = (load('data/stickers.json', None) or {}).get('items') or []
    have = [x['name'] for x in stickers() if x.get('name')]
    todo = [x for x in items if not x.get('name') and not x.get('removed') and x.get('img')]
    out = []
    for k in range(0, min(len(todo), 96), 8):
        group, imgs = [], []
        for x in todo[k:k + 8]:
            try:
                with open(path(x['img']), encoding='utf-8') as f:
                    raw = unseal(f.read())
            except OSError:
                continue
            group.append(x)
            imgs.append((raw, 'image/png' if raw[:4] == b'\x89PNG' else 'image/jpeg'))
        if not group:
            continue
        got = gemini_vision_many(f'메신저 이모티콘 그림 {len(group)}장이야. 순서대로 한국어 JSON 배열 하나로만 답해: [{{"name": 이름(2~8자, 표정·행동·기분이 바로 떠오르게, 예: 등돌림, 출근완, 초롱초롱), "use": 언제 쓰는지(한 줄, 예: 삐졌을 때, 말 안 섞을 때)}}, ...]. 그림 속 글자가 있으면 이름에 반영해. 이름끼리 겹치지 않게. '
                                 + ('이미 있는 이름과도 겹치지 않게: ' + ', '.join(have[-80:]) if have else ''), imgs)
        if isinstance(got, dict):
            got = next((v for v in got.values() if isinstance(v, list)), [])
        if not isinstance(got, list):
            continue
        for x, g in zip(group, got):
            if not isinstance(g, dict) or not str(g.get('name') or '').strip():
                continue
            nm = re.sub(r'\s+', ' ', str(g['name'])).strip()[:20]
            out.append({'id': x['id'], 'name': nm, 'use': str(g.get('use') or '').strip()[:60]})
            have.append(nm)
        print(f'[이모티콘] {len(out)}개 이름 붙임')
        time.sleep(5)
    return {'stickers': out} if out else None


def sticker_name(sid):
    return next((x['name'] for x in stickers() if x['id'] == sid), '이모티콘')


def sticker_use(sid):
    return next((x.get('use', '') for x in stickers() if x['id'] == sid), '')


def sticker_id(name):
    key = re.sub(r'\s+', '', name or '')
    for x in stickers():
        if re.sub(r'\s+', '', x['name']) == key:
            return x['id']
    for x in stickers():
        n = re.sub(r'\s+', '', x['name'])
        if key and (key in n or n in key):
            return x['id']
    return None


def sticker_item(item):
    m = STICKER_RE.fullmatch((item.get('text') or '').strip())
    if m:
        sid = sticker_id(m.group(1))
        if sid:
            item['sticker'] = sid
            item['text'] = ''
    return item


STK_GOT = ('\n- 상대가 보낸 (이모티콘: …)은 말끝에 붙는 표정 정도로만 받아. 그림 속 동작이나 모습을 짚거나 묻거나 해석하지 마(예: "드러누워 있는 건 뭔데", "그 표정은 뭐냐" 금지). '
           '이모티콘은 없는 셈 치고 글로 한 말에만 답해. 이모티콘만 달랑 왔으면 짧게 넘기거나 하던 얘기를 이어.')


def sticker_rule():
    if not stickers():
        return ''
    names = ' / '.join(f"{x['name']}({x['use']})" if x.get('use') else x['name'] for x in stickers())
    return ('\n- 이모티콘(그림 스티커)도 쓸 수 있어. 상황에 딱 맞을 때만 가끔(대화 몇 번에 한 번 정도), 성격대로. '
            f'보낼 땐 말풍선 하나를 통째로 (이모티콘: 이름) 형식으로. 이름은 괄호 앞 이름만 쓰고, 괄호 안 용도에 맞을 때만. 목록: {names}')


def bubbles(cfg, text, keep=False):
    limit = bub_max(cfg)
    name = re.escape(C(cfg, 'ai_name'))
    raw = text
    text = clean(raw, keep)
    if not text.strip():          # 행동 지문만 써서 다 지워졌으면 그 지문이라도 보냄 ('…'만 가는 것 방지)
        text = clean(raw, True)
    text = PHOTO.sub(lambda m: f'\n(사진: {m.group(1).strip()})\n', text)
    parts = []
    for p in re.split(r'\n+', text):
        p = re.sub(rf'^{name}\s*[:：]\s*', '', p.strip()).strip().strip('"“”').strip()
        if p:
            parts.append(p)
    if C(cfg, 'one_sentence'):      # 말풍선 하나에 한 문장
        out = []
        for p in parts:
            out += [p] if solo(p) else [x.strip() for x in SENT_END.split(p) if x.strip()]
        parts = out
    while len(parts) > limit:       # 넘치면 뒤에서부터 옆 말풍선과 합침 (말이 잘리지 않게, 사진은 따로)
        i = next((i for i in range(len(parts) - 1, 0, -1)
                  if not solo(parts[i]) and not solo(parts[i - 1])), None)
        if i is None:
            parts = parts[:limit]
            break
        parts[i - 1:i + 1] = [parts[i - 1] + ' ' + parts[i]]
    if not parts:          # 뭘 받았길래 다 지워졌는지 모양만 남김 (글자는 가림)
        print(f"[빈 답] 길이 {len(raw or '')} · 모양 {re.sub(r'[0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ]', 'x', (raw or '')[:160])!r}")
    return [nodot(p) for p in parts] or ['…']


# ---------------------------------------------------------------- 내 메시지에 답장
def new_photos(store, pending):
    out = []
    for r in store['view']:
        if r.get('img') and r['id'] in pending:
            r['_new'] = True
            try:
                with open(path(r['img']), encoding='utf-8') as f:
                    out.append(('image/jpeg', base64.b64encode(unseal(f.read())).decode()))
            except OSError:
                print('[사진 못 읽음]')
    return out[-3:]


def mins(a, b):
    try:
        return int(abs((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds()) // 60)
    except (TypeError, ValueError):
        return None


def say_gap(n):
    if n is None:
        return '모름'
    if n < 1:
        return '1분도 안 돼서'
    if n < 60:
        return f'{n}분 만에'
    h, m = divmod(n, 60)
    return f'{h}시간 {m}분 만에' if m else f'{h}시간 만에'


def gap_note(store, pending, u, t):
    """시간 계산은 코드가 해서 숫자를 그대로 줌 (모델이 시각 빼기를 자주 틀림)"""
    first = pending[0]['at']
    prev_ai = [r['at'] for r in store['view'] if r['from'] == 'ai' and r['at'] < first]
    lines = [f"\n- 지금 시각 {t.strftime('%H:%M')}."]
    if prev_ai:
        lines.append(f"{u}의 이번 메시지는 네 마지막 말 이후 {say_gap(mins(prev_ai[-1], first))} 왔어.")
    ago = mins(pending[-1]['at'], t.isoformat()) or 0
    lines.append(f"{u}이(가) 마지막으로 보낸 건 " + ('방금.' if ago < 1 else say_gap(ago).replace(' 만에', '') + ' 전.'))
    lines.append('시간이나 걸린 시간을 말할 땐 이 숫자만 써. 직접 계산하지 마. 몇 분 뒤, 몇 시까지 같은 마감은 지금 시각 기준으로 말이 되게.')
    return fix_josa(' '.join(lines))


CONT_NOTE = {
    'basic': '앞 대화 흐름에 이어서',
    'meet': '{u}이(가) 너랑 직접 만나게 되는 쪽으로 (만나자고 하거나, 근처라거나, 찾아가겠다거나)',
    'pass': '지금 벌어지던 일은 이미 끝난 걸로 치고, 그다음 상황에서',
    'third': '다른 인물이 자연스럽게 끼어든 상황에서 (옆에 누가 있다거나, 누가 찾아왔다거나). 그 인물은 세계관에 맞게',
    'happen': '가벼운 해프닝이 생긴 상황에서',
    'urgent': '급하고 심각한 일이 생긴 상황에서. 과장하지 말고 캐릭터답게',
}
REGEN_NOTE = {
    'basic': '',
    'char': '캐릭터 설정(성격, 말투, 관계)을 처음부터 다시 꼼꼼히 읽고 거기에 딱 맞게.',
    'me': '{u}에 대한 정보를 다시 꼼꼼히 읽고 거기에 맞게.',
    'style': '메시지 쓰는 법, 말투 규칙, 금지 사항을 다시 꼼꼼히 읽고 지켜서.',
}


def steer_note(store, pending, cfg, u):
    """이어서 진행 · 다시 답하기 지시"""
    out = ''
    conts = [r for r in pending if r.get('cont')]
    if conts:
        c = conts[-1]
        after = [r for r in pending if r['at'] > c['at'] and (r.get('text') or r.get('img'))]
        how = CONT_NOTE.get(c['cont'], CONT_NOTE['basic']).replace('{u}', u)
        out += fix_josa(f"\n- 이어서 진행: {how} 이야기를 이어가." + ('' if after else f" {u}의 새 메시지는 없으니 네가 먼저 보내는 메시지로 써."))
    regs = [r for r in pending if r.get('regen')]
    if regs:
        g = regs[-1]
        note = (g.get('regenNote') or '').strip() if g['regen'] == 'custom' else REGEN_NOTE.get(g['regen'], '').replace('{u}', u)
        out += fix_josa('\n- 다시 답하기: 앞에서 쓴 답장이 마음에 안 들어서 지웠어. 같은 말 되풀이하지 말고 새로 써.' + (f' {note}' if note else ''))
    return out


MONEY_RE = re.compile(r'^\(\s*송금\s*[:：]\s*([0-9,]+)\s*원?\s*(?:[,/·]\s*([^()]*?))?\s*\)$')


QUOTE_RE = re.compile(r'\(\s*(?:답장|인용)\s*[:：]\s*([^()\n]{1,80})\)')
QMARK_RE = re.compile(r'⟦q(\d+)⟧')


def quote_marks(text):
    """'(답장: 상대 말 일부)' → 말풍선 나누는 동안 안 깨지게 표시로 바꿔 둠. (바꾼 글, 인용한 말들)"""
    qs = []

    def f(m):
        qs.append(m.group(1).strip().strip('"“”\''))
        return f' ⟦q{len(qs) - 1}⟧ '
    return QUOTE_RE.sub(f, text or ''), qs


def quote_items(items, qs, store, cfg):
    """표시가 붙은 말풍선 → 내 말 인용 답장 (못 찾으면 표시만 떼고 그냥 말풍선)"""
    pool = [r for r in store['view'][-40:] if r.get('from') == 'me' and (r.get('text') or '').strip() and not r.get('regen')]
    norm = lambda x: re.sub(r'[\s.…~!?,]+', '', x or '')
    carry, out = None, []
    for it in items:
        t = it.get('text') or ''
        ids = [int(x) for x in QMARK_RE.findall(t)]
        t = re.sub(r'\s*⟦q\d+⟧\s*', ' ', t).strip()
        if ids:
            carry = ids[0]
        if ids and not t:              # 표시만 있는 말풍선: 다음 말풍선에 붙임
            continue
        it['text'] = t
        if carry is not None and t:
            q = norm(qs[carry]) if carry < len(qs) else ''
            hit = next((r for r in reversed(pool) if q and q in norm(r['text'])), None)
            if not hit and len(q) >= 4:
                hit = next((r for r in reversed(pool) if q[:4] in norm(r['text']) or norm(r['text']) in q), None)
            if hit:
                it['reply'] = {'id': hit['id'], 'who': who(cfg, hit), 'text': clip(hit['text'], 80)}
            carry = None
        out.append(it)
    return out


SIZE_RE = re.compile(r'^\s*\(\s*(크게|작게)\s*\)\s*(?=\S)')


def size_item(item):
    """'(크게) 말' · '(작게) 말' → 글자를 키우거나 줄인 말풍선"""
    m = SIZE_RE.match(item.get('text') or '')
    if m:
        item['text'] = item['text'][m.end():].strip()
        if not solo(item['text']):
            item['sz'] = 'big' if m.group(1) == '크게' else 'small'
    return item


def code_name(cfg, me=False):
    """'코드네임: …' 이 적혀 있으면 그 이름, 없으면 평소 이름"""
    for t in ([P(cfg, 'user')] if me else [cfg.get('mt_info'), P(cfg, 'character')]):
        m = re.search(r'''코드\s*네임\s*\**\s*[:：]\s*\**\s*['"‘’“”]?([^\n,.(（/·|'"‘’“”*]{1,16})''', str(t or ''))
        if m:
            return m.group(1).strip()
    return C(cfg, 'user_name' if me else 'ai_name')


def money_item(item):
    """'(송금: 30000원, 메모)' 말풍선 → 송금 카드"""
    m = MONEY_RE.match(item.get('text') or '')
    if m:
        amt = int(m.group(1).replace(',', '') or 0)
        if 0 < amt <= 100000000:
            item['money'] = {'amt': amt, 'memo': (m.group(2) or '').strip()[:40]}
            item['text'] = ''
    return item


STATUS_RE = re.compile(r'^\s*(?:([^\n:：()]{1,12})[:：]\s*)?\(\s*상메\s*[:：]\s*([^)\n]{0,60}?)\s*\)\s*$', re.M)


def status_of(cfg, pid):
    base = load(CONFIG, None) or {}
    return (base.get('status') if pid == 'main' else ((base.get('people') or {}).get(pid) or {}).get('status')) or ''


def pick_status(cfg, text):
    """'(상메: …)' 줄 → ({인물 id: 새 상메}, 그 줄 뺀 글)"""
    out = {}
    for m in STATUS_RE.finditer(text):
        who_n, val = (m.group(1) or '').strip(), m.group(2).strip().strip('"“”')
        pid = room_pid(cfg)
        if GROUP:
            pid = next((k for k, pc in GROUP if who_n and (C(pc, 'ai_name') == who_n or C(pc, 'ai_name')[1:] == who_n)), GROUP[0][0])
        if pid:
            out[pid] = val[:60]
    return out, STATUS_RE.sub('', text).strip()


REACTS = ['❤️', '😂', '😮', '😢', '👍', '🔥']
REACT_RE = re.compile(r'^\s*(?:[^\n:：]{1,12}[:：]\s*)?\(\s*반응\s*[:：]\s*([^)\n]{1,12}?)\s*\)\s*$', re.M)


# ---------------------------------------------------------------- 사진을 진짜 그림으로 (NovelAI)
NAI_NEG = ('nsfw, nude, lowres, bad anatomy, bad hands, missing fingers, extra digits, fewer digits, text, logo, signature, '
           'watermark, username, error, cropped, worst quality, low quality, jpeg artifacts, blurry')
NAI_STYLE = 'photo (medium), realistic lighting, smartphone photo, candid, no humans'


EXPR = ('외모 태그는 가중치 문법(1.5::태그::, -1::태그들::)까지 글자 그대로 옮겨. 음수 가중치(-1:: ... ::) 안에 든 태그는 빼라는 뜻이니 표정이나 외모로 쓰지 마. '
        '외모 태그엔 표정이 없을 수 있어. 사람이 나오면 그 순간 상황과 그 사람 성격에 맞는 표정·눈 태그를 1~3개 직접 골라 넣어'
        '(예: expressionless, light smile, smirk, annoyed, frown, sleepy, half-closed eyes, embarrassed, blush, laughing, surprised). '
        '옷: 외모 태그에 옷이 없으면 그 순간 시간·장소·상황(집, 잠옷, 외출, 날씨)과 그 사람 스타일에 맞게 직접 넣어. 옷 태그가 있으면 그건 평소 옷이고, 상황이 확실히 다르면(자기 전, 씻은 뒤, 차려입는 자리) 바꿔. '
        '외모 태그 안에 있는 표정 태그(smile, mischievous, blush 같은)는 그 사람이 웃을 때 짓는 표정이야. 웃거나 기분 좋은 장면이면 그대로 쓰고, 아닌 장면이면 빼고 상황에 맞는 걸로 바꿔. 늘 웃는 얼굴로 그리지 마. ')


def smile_note(cfg):
    out = []
    if (cfg.get('nai_lookx') or '').strip():
        out.append(f"{C(cfg, 'ai_name')}이(가) 웃는 얼굴이면 이 태그로: {cfg['nai_lookx'].strip()}")
    if (cfg.get('user_lookx') or '').strip():
        out.append(f"{C(cfg, 'user_name')}이(가) 웃는 얼굴이면 이 태그로: {cfg['user_lookx'].strip()}")
    if (cfg.get('nai_wear') or '').strip():
        out.append(f"{C(cfg, 'ai_name')}이(가) 나오면 옷은 이 의상 태그로(설명에 다른 옷이 나오거나 장소상 안 맞으면 그 옷으로 바꿔): {cfg['nai_wear'].strip()}")
    if (cfg.get('user_wear') or '').strip():
        out.append(f"{C(cfg, 'user_name')}이(가) 나오면 옷은 이 의상 태그로(설명에 다른 옷이 나오거나 장소상 안 맞으면 그 옷으로 바꿔): {cfg['user_wear'].strip()}")
    return ''.join(f"- {x}\n" for x in out)


NO_LOOK = ('그림체 · 화질 · 촬영 느낌 태그는 넣지 마(realistic, photorealistic, photo, camera phone, phone photo, flash photography, low resolution, jpeg artifacts, blurry, film grain 같은 것). '
           '그림체는 따로 붙여. 무엇이 · 어디에 · 언제 · 어떤 구도인지만.')
LOOK_RE = re.compile(r'^(?:\d+(?:\.\d+)?::)?\s*(?:photo\b.*|.*\bphoto(?:graph(?:y)?)?|photorealistic|realistic(?: lighting)?|hyperrealistic|camera phone|phone camera|smartphone photo|.*resolution|lowres|jpeg artifacts|(?:slightly )?blurry(?: background)?|film grain|flash photography|candid|grainy|noise|chromatic aberration|korean)\s*(?:::)?$', re.I)


def drop_look(tags, style):
    """그림체를 따로 정해 뒀으면 AI가 멋대로 붙인 사진 · 화질 태그는 빼기 (그림체랑 부딪혀서 그림이 이상해짐)"""
    if not style:
        return tags
    out, inside = [], False
    for x in str(tags).split(','):
        x = x.strip()
        if not x:
            continue
        n = x.count('::')
        if not inside and not n and LOOK_RE.match(x):        # 가중치 묶음(1.5::… ::, -1::… ::) 안 태그는 건드리지 않음
            continue
        out.append(x)
        if n % 2:
            inside = not inside
    return ', '.join(out)


def nai_style(cfg, mine=False):
    """쓸 그림체 태그: 캐릭터에 정해 둔 것 → 설정의 '쓸 그림체' → 기본. '*'면 그릴 때마다 아무거나"""
    base = str(cfg.get('nai_style') or '')
    sts = {str(x.get('id')): str(x.get('t') or '') for x in cfg.get('nai_styles') or [] if isinstance(x, dict) and str(x.get('t') or '').strip()}
    own = '' if mine is True else str((cfg['_pick'] if '_pick' in cfg else cfg.get('nai_pick_main')) or '')          # 내가 올린 사진은 캐릭터 그림체 말고 설정대로
    k = own or str(cfg.get('nai_pick') or '')
    st = random.choice([x for x in [base] + list(sts.values()) if x.strip()] or ['']) if k == '*' else base if k == 'base' else sts.get(k, base)
    return re.sub(r'[\r\n]+', ' ', st).strip().strip(',')


def nai_prompt(cfg, desc, mine=False):
    """사진 설명 → NovelAI 태그. 본인이 찍힌 사진이면 외모 태그를 그대로 넣음 (mine: 사용자가 올린 사진, 'scene': 현실방 삽화)"""
    look = (cfg.get('nai_look') or '').strip()
    if mine == 'scene':
        ul = (cfg.get('user_look') or '').strip()
        ask = (f"소설 장면 설명을 NovelAI(danbooru 태그) 프롬프트로 바꿔. 영어 태그만 쉼표로, 한 줄로.\n"
               f"장면: {desc}\n"
               f"- {C(cfg, 'ai_name')}이(가) 나오면 '1boy'와 이 외모 태그를 글자 그대로: {look or '(없음)'}\n"
               + (f"- {C(cfg, 'user_name')}이(가) 나오면 이 외모 태그를 글자 그대로: {ul}\n" if ul else f"- {C(cfg, 'user_name')}은(는) 얼굴 안 보이게(뒷모습, 손, 일부만). 외모 태그 넣지 마.\n") +
               f"- 둘 다 나오면 인원 태그 맞게. 장소·시간대·조명·구도·표정 태그를 넣어. {EXPR}\n" + smile_note(cfg) + f"- 노출이나 성적인 태그는 절대 넣지 마.\n"
               f"- 시대: {'2004년 한국' if ERA == '2004' else '현재'}.\n- {NO_LOOK}")
        try:
            tags = ask_tags(cfg, ask)
        except SystemExit:
            return ''
        tags = re.sub(r'[\r\n]+', ' ', tags).strip().strip('`').strip()
        style = nai_style(cfg, mine)
        tags = drop_look(tags, style)
        era = '2000s (style), y2k' if ERA == '2004' else ''
        return ', '.join(x for x in [style, tags, era, '' if style else 'masterpiece, best quality'] if x)
    if mine:
        ask = (f"미니홈피 사진첩에 올린 사진 설명을 NovelAI(danbooru 태그) 프롬프트로 바꿔. 영어 태그만 쉼표로, 한 줄로.\n"
               f"사진 설명: {desc}\n"
               f"- 사람이 안 나오는 사진이면 'no humans'를 넣고 장면 태그만.\n" +
               (f"- 사람이 나오는 사진이면 그건 올린 사람({C(cfg, 'user_name')}) 본인이야(셀카, 거울샷, 누가 찍어 준 사진). 인원 태그(1girl 등)와 아래 외모 태그를 글자 그대로 넣어. 외모 태그: {(cfg.get('user_look') or '').strip()}\n- 다른 사람은 넣지 마. 설명에 다른 사람이 꼭 나오면 얼굴 안 보이게.\n" if (cfg.get('user_look') or '').strip() else
                f"- 사람이 나와야 하면 얼굴은 안 보이게(손, 뒷모습, 실루엣 정도). 성별·외모 태그는 넣지 마.\n") +
               f"- {EXPR}\n" + smile_note(cfg) + f"- 노출이나 성적인 태그는 절대 넣지 마.\n- {NO_LOOK}")
        try:
            tags = ask_tags(cfg, ask)
        except SystemExit:
            return ''
        tags = clean_tags(tags)
        style = nai_style(cfg, mine)
        tags = drop_look(tags, style)
        return ', '.join(x for x in [style, tags, '2000s (style), y2k' if ERA == '2004' else '', '' if style else 'masterpiece, best quality'] if x)
    era = '2000s (style), y2k' if ERA == '2004' else ''
    ask = (f"메신저로 보낸 사진 설명을 NovelAI(danbooru 태그) 프롬프트로 바꿔. 영어 태그만 쉼표로, 한 줄로.\n"
           f"사진 설명: {desc}\n"
           f"보낸 사람: {C(cfg, 'ai_name')}\n"
           f"- 사람이 안 나오는 사진(물건, 풍경, 음식 등)이면 'no humans'를 넣고 장면 태그만.\n"
           f"- 보낸 사람 본인이 나오는 사진(셀카, 거울샷, 손이나 몸 일부, 설명에 보낸 사람 이름이나 '본인'이라고 적힌 사람)이면 '1boy'와 아래 외모 태그를 글자 그대로 넣어. 외모 태그: {look or '(없음)'}\n"
           f"- 사람이 나오는데 누군지 안 적혀 있으면 보낸 사람 본인으로 봐. 외모 태그 없이 사람을 지어내지 마.\n" +
           (f"- {C(cfg, 'user_name')}이(가) 같이 나오거나 {C(cfg, 'user_name')}을(를) 찍은 사진이면 그 사람 외모 태그도 글자 그대로 넣어(둘 다 나오면 인원 태그도 맞게). {C(cfg, 'user_name')} 외모 태그: {(cfg.get('user_look') or '').strip()}\n- 그 밖의 다른 사람은 넣지 마. {EXPR}\n" + smile_note(cfg) + f"- 노출이나 성적인 태그는 절대 넣지 마.\n" if (cfg.get('user_look') or '').strip() else
            f"- 다른 사람은 넣지 마. {EXPR}\n" + smile_note(cfg) + f"- 노출이나 성적인 태그는 절대 넣지 마.\n") +
           f"- 시대: {'2004년 한국' if ERA == '2004' else '현재'}.\n- {NO_LOOK}")
    try:
        tags = ask_tags(cfg, ask)
    except SystemExit:
        return ''
    tags = clean_tags(tags)
    style = nai_style(cfg, mine)
    tags = drop_look(tags, style)
    return ', '.join(x for x in [style, tags, era, '' if style else 'masterpiece, best quality'] if x)


def ask_tags(cfg, ask):
    """태그 한 줄 받기. 번호만 오거나 비면 한 번 더 묻고, 그래도 이상하면 빈칸(이상한 그림 안 그리게)"""
    for i in range(2):
        t, _ = gemini(models(cfg, 'light'), '너는 이미지 프롬프트를 만드는 도구야. 영어 태그를 쉼표로 이어 한 줄만 출력해. 번호, 목록 기호, 설명 문장은 쓰지 마.',
                      ask + ('' if not i else '\n\n번호(1. 2.) 없이, 태그만 쉼표로 이어서 한 줄로 다시.'), max_tokens=400, temperature=0.4, think_level='off')
        t = clean_tags(t)
        if len(re.findall(r'[a-z]{3,}', t)) >= 3:
            return t
        print('[그림] 태그가 이상해서 다시:', t[:60])
    raise SystemExit('태그를 못 만들었어요')


def clean_tags(t):
    """AI가 준 태그 줄 정리: 번호(1. 2)) · 목록 기호 · 따옴표 · 설명 문장 빼기"""
    t = str(t or '').strip().strip('`')
    lines = [l for l in t.splitlines() if l.strip()]
    if len(lines) > 1:            # 여러 줄이면 쉼표 많은 줄(진짜 태그 줄)을 고름
        lines = [max(lines, key=lambda l: l.count(','))]
    t = lines[0] if lines else ''
    t = re.sub(r'^\s*(?:태그|tags?|prompt)\s*[:：]\s*', '', t, flags=re.I)
    t = re.sub(r'(^|,)\s*(?:\d+[.)]|[-*•·])\s+', r'\1 ', t)
    return ', '.join(x.strip().strip('"\'') for x in t.split(',') if x.strip())


def nai_draw(cfg, desc, mine=False, prompt=None):
    """그림 한 장 → 저장소 경로. 못 그리면 None"""
    token = os.environ.get('NAI_TOKEN', '').strip()
    if not token or not cfg.get('nai_on'):
        return None
    import io
    import zipfile
    prompt = (prompt or '').strip() or nai_prompt(cfg, desc, mine)
    if not prompt:
        return None
    selfie = '1boy' in prompt or '1girl' in prompt
    def num(k, d, lo, hi):
        try:
            return max(lo, min(hi, float(cfg.get(k) if cfg.get(k) not in (None, '') else d)))
        except (TypeError, ValueError):
            return d
    size = str(cfg.get('nai_size') or '832x1216')
    w, h = (int(size.split('x')[0]), int(size.split('x')[1])) if selfie and re.fullmatch(r'\d+x\d+', size) else (1024, 1024)
    neg = str(cfg.get('nai_neg') or '').strip() or NAI_NEG
    if 'nsfw' not in neg:
        neg = 'nsfw, nude, ' + neg              # 노출 그림은 항상 막기
    seed = int(num('nai_seed', 0, 0, 2 ** 32 - 1)) or random.randint(1, 2 ** 32 - 1)
    body = {'input': prompt, 'model': cfg.get('nai_model') or 'nai-diffusion-5-full', 'action': 'generate',
            'parameters': {'params_version': 3, 'width': w, 'height': h, 'scale': num('nai_scale', 5, 0, 10),
                           'sampler': cfg.get('nai_sampler') or 'k_euler_ancestral', 'cfg_rescale': num('nai_rescale', 0, 0, 1),
                           'steps': int(num('nai_steps', 28, 1, 50)), 'n_samples': 1, 'ucPreset': 0, 'qualityToggle': True, 'noise_schedule': 'karras',
                           'seed': seed, 'negative_prompt': neg,
                           'v4_prompt': {'caption': {'base_caption': prompt, 'char_captions': []}, 'use_coords': False, 'use_order': True},
                           'v4_negative_prompt': {'caption': {'base_caption': neg, 'char_captions': []}, 'legacy_uc': False}}}
    png = None
    tried = []
    for model in dict.fromkeys([body['model'], 'nai-diffusion-5-full', 'nai-diffusion-4-5-full']):   # 모델 이름이 안 맞으면 다음 걸로
        body['model'] = model
        req = urllib.request.Request('https://image.novelai.net/ai/generate-image', data=json.dumps(body).encode(), method='POST',
                                     headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token,
                                              'User-Agent': 'CherryTalk/1.0 (personal app; github.com/dengdeng-ai/cherrytalk)'})      # 기본 Python-urllib 이름표는 막힘(1010)
        try:
            with urllib.request.urlopen(req, timeout=150) as r:
                raw = r.read()
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                png = z.read(z.namelist()[0])
            print(f'[그림] 모델 {model}')
            break
        except urllib.error.HTTPError as e:
            tried.append(f'{model}: HTTP {e.code} {e.read()[:200]!r}')
            if e.code in (401, 402, 403, 429):
                break                                 # 토큰·Anlas·한도 문제는 모델 바꿔도 같음
        except Exception as e:
            tried.append(f'{model}: {type(e).__name__}')
    if png is None:
        print('[그림] 실패\n' + '\n'.join(tried))
        return None
    data = png
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(png)).convert('RGB')
        out = io.BytesIO(); im.save(out, 'JPEG', quality=88); data = out.getvalue()
    except Exception:
        pass
    rel = f"data/images/ai/{int(time.time() * 1000)}_{random.randint(1000, 9999)}.enc"
    os.makedirs(os.path.dirname(path(rel)), exist_ok=True)
    with open(path(rel), 'w', encoding='utf-8') as f:
        f.write(seal(data))
    print(f'[그림] {rel} ← {prompt[:120]}')
    return {'img': rel, 'land': w > h, 'nai': prompt}


def make_redraw(store, cfg, key):
    """그림 다시 뽑기 · 고친 프롬으로 다시 그리기 (key: 말풍선 id 또는 ig:게시물 id)"""
    if key.startswith('ig:'):
        gid = key[3:]
        x = next((p for p in (load(INSTA, None) or {}).get('posts') or [] if p.get('id') == gid), None)
        if not x:
            return None
        by = x.get('by')
        pc = wear_persona(cfg, x.get('acct') or '', cfg) if by == 'me' else person_cfg(cfg, by)        # 내 글은 올린 프로필의 외모로
        old = x.get('naiReq') or x.get('nai')
        lk = [t.strip() for t in str(pc.get('user_look') or '').split(',') if t.strip()]
        if by == 'me' and not x.get('naiReq') and x.get('desc') and lk and sum(1 for t in lk if t in (old or '')) < max(1, len(lk) // 2):
            old = None          # 예전 태그에 이 프로필 외모가 없으면(다른 프로필 외모로 그려졌던 글) 태그부터 다시 뽑음
        got = nai_draw(dict(pc, nai_on=True), x.get('desc') or x.get('caption') or '', mine=(by == 'me'), prompt=old)
        return {'insta': [{'op': 'img', 'id': gid, 'img': (got or {}).get('img') or '', 'nai': (got or {}).get('nai') or '', 'redo': True}]}
    it = next((r for r in store['chat'] if r.get('id') == key), None)
    if not it:
        return None
    pc = cfg
    if GROUP and it.get('who'):
        pc = next((c for k, c in GROUP if k == it['who']), cfg)
        pc = dict(pc, **{k: v for k, v in cfg.items() if k.startswith('nai_') and k != 'nai_look'})
    got = nai_draw(dict(pc, nai_on=True), it.get('caption') or '', mine=('scene' if it.get('illu') else False), prompt=it.get('naiReq') or it.get('nai'))
    return {'redraw': dict({'id': key}, **(got or {'fail': True}))}


def draw_photos(cfg, items):
    for it in items:
        m = PHOTO.fullmatch((it.get('text') or '').strip())
        if not m:
            continue
        pc = cfg
        if GROUP and it.get('who'):
            pc = next((c for k, c in GROUP if k == it['who']), cfg)
            pc = dict(pc, **{k: v for k, v in cfg.items() if k.startswith('nai_') and k != 'nai_look'})
        got = nai_draw(pc, m.group(1))
        if got:
            it.update(got)
            it['caption'] = m.group(1)
            it['text'] = ''
    return items


def make_suggest(store, cfg):
    """자동 답변: 내가 보낼 다음 메시지를 대신 써 줌 (보내지는 않음)"""
    t = now()
    u, me_info = C(cfg, 'user_name'), P(cfg, 'user')
    ai_name = '단톡방 사람들' if GROUP else C(cfg, 'ai_name')
    prompt = (fix_josa(f"너는 {u}의 입장에서 {ai_name}에게 보낼 다음 카톡 메시지를 대신 써 주는 도우미야. 캐릭터 연기는 하지 마.\n\n") +
              (f"# {u}에 대해\n{me_info}\n\n" if me_info else '') +
              f"# 기억\n{memory(store)}\n\n"
              f"# 대화 (최근)\n{history(store, cfg) or '(없음)'}\n\n"
              f"# 쓰는 법\n- 지금은 {t.strftime('%H:%M')}. 바로 앞 흐름에 맞게 {u}이(가) 보낼 법한 말을 1~2줄로.\n"
              f"- {u}의 말투(대화 기록 속 {u} 메시지)를 그대로 따라 해. 오타, 줄임말, ㅋㅋ 같은 습관까지.\n"
              "- 메시지 본문만. 따옴표, 설명, 이름 붙이지 마. 줄이 여러 개면 줄바꿈으로.")
    if FACE and not NOVEL:
        prompt += fix_josa(f"\n\n# 이 방은 카톡이 아니라 직접 만나서 같이 있는 방이야\n"
                           f"- {u}이(가) 할 다음 말을 딱 한 줄로. 몸짓이 필요하면 그 줄 맨 앞에 *별표*로 짧게. {ai_name}의 말이나 행동은 쓰지 마.")
    elif FACE:
        prompt += fix_josa(f"\n\n# 이 방은 카톡이 아니라 직접 만나 있는 장면을 소설처럼 주고받는 방이야\n"
                           f"- {u}이(가) 쓸 다음 차례를 써. 대화 기록 속 {u}의 쓰는 방식(행동은 *별표*, 대사, 서술 시점)을 그대로 따라.\n"
                           f"- {ai_name}의 말이나 행동은 쓰지 마. 2~5줄.")
    text, model = gemini(models(cfg, 'light'), '본문만 출력해.', prompt, max_tokens=700 if FACE else 300, temperature=0.9, think_level='off')
    if not FACE:
        text = re.sub(r'^["“”\']|["“”\']$', '', text.strip()).strip()
    return {'suggest': {'text': text.strip()[:1500 if FACE else 400], 'at': stamp()}}


def make_chat(store, cfg):
    upto = store.get('answered_upto') or ''
    pending = [r for r in store['view'] if r['from'] == 'me' and r['at'] > upto]
    if not pending:
        print('답할 메시지가 없어요.')
        return None
    t = now()
    day = t.strftime('%Y-%m-%d')
    today = len({r['at'] for r in store['chat'] if r['from'] == 'ai' and r['at'][:10] == day})
    if today >= int(C(cfg, 'max_chat_replies_per_day')):
        print('오늘 답장 한도를 넘었어요.')
        return None
    imgs = new_photos(store, {r['id'] for r in pending})
    u = C(cfg, 'user_name')
    if GROUP:
        how = (f"# 쓰는 법\n{names(cfg, P(cfg, 'group', GROUP_RULE))}\n"
               f"- 전부 합쳐 최대 {int(C(cfg, 'max_bubbles')) + 3}줄. 줄마다 맨 앞에 '이름: '.\n")
    else:
        how = (f"# 쓰는 법\n{names(cfg, chat_how(cfg))}\n"
               f"- 말풍선마다 줄을 바꿔. 메시지 본문만, 최대 {bub_max(cfg)}줄.\n"
               + ('' if own_world(cfg) else f"- 말투의 길이와 리듬은 캐릭터 설정의 말투·예시 그대로. 예시가 짧고 툭툭 던지는 말이면 말풍선도 그만큼 짧게 끊어. 한 말풍선에 말 두 개를 붙이거나, 이유·설명·덧말을 늘어놓지 마. 꼭 할 말이 아니면 빼.\n"))
    prompt = (fix_josa(f"지금은 {date_label(day)} {t.strftime('%H:%M')}. {u}이(가) 메시지를 보냈어. 이어서 답장해.\n\n") +
              f"# 기억 (지금까지 알게 된 것)\n{memory(store)}\n\n"
              + (f"# 다른 방에서 있었던 일\n{other_memory(cfg)}\n\n" if other_memory(cfg) else '')
              + ((f"# {'바로 전까지 주고받은 문자' if FACE else '최근에 직접 만나서 있었던 장면'} (같은 이야기의 앞뒤야. 시각 보고 이어서)\n{paired_recent(cfg)}\n\n") if paired_recent(cfg) else '') +
              lore_note(cfg, history(store, cfg)[-900:]) +
              shift_note(store, cfg) +
              f"# 최근 편지\n{clip((store['letters'].get(max(store['letters'] or [''])) or {}).get('body'), 400) or '(없음)'}\n\n"
              f"# 대화 (마지막이 방금 온 메시지)\n{history(store, cfg)}\n\n" +
              how)
    extras = []                       # 가끔 쓸 수 있는 기능: 한 줄씩, 한곳에 모음
    if not FACE and not call_id_peek(store, pending):
        extras.append(names(cfg, P(cfg, 'photo', '사진: 말풍선 하나를 통째로 (사진: 무엇을 찍은 건지 짧게)')).lstrip('- '))
        extras.append('음성메시지(손이 안 비거나, 지쳤거나, 글로 치기 애매한 말일 때): 말풍선 하나를 통째로 (음성메시지: 목소리 느낌 · 한 말). 예: (음성메시지: 숨찬 목소리로 · 나 방금 끝났어). 한 말은 입으로 한 그대로 한두 문장')
        extras.append('글자 크기(소리치거나 신났을 때, 또는 속삭이거나 슬쩍 흘릴 때): 말풍선 맨 앞에 (크게) 또는 (작게). 예: (작게) 보고 싶다고. 한 답에 한 말풍선만')
        if ark_can_go(store, cfg):
            extras.append('임무 나가기(네가 있는 곳은 사람을 쉬지 않고 굴려서 호출이 잦아. 이건 가끔보다 자주 써도 돼): 나간다는 말을 하고 맨 마지막 줄에 (임무 투입). 이걸 안 썼으면 지금 나간다고 하지 마')
            if random.random() < .08:          # 대화 중에 갑자기 호출
                prompt += '\n\n# 방금 생긴 일\n호출이 와서 지금 바로 임무에 나가야 해. 상대 말에 짧게 답하고 나간다고 한 다음, 맨 마지막 줄에 (임무 투입) 을 꼭 써.'
    prompt += fix_josa('\n\n# 지킬 것'
                       '\n- 방금 온 말에 먼저 반응해. 오타나 대충 친 말은 바로 앞 흐름에 넣어 보고 제일 말 되는 뜻으로 읽어. 정말 모르겠으면 되물어.'
                       + ('\n- 성격, 말투, 거리감은 캐릭터 설정이랑 상대 프로필에 적힌 관계 그대로. 거기 적힌 호칭, 애칭, 애정 표현, 챙김은 아끼지 말고 그대로 써. 애칭은 답마다 붙이진 말고 자연스럽게 자주. 위의 쓰는 법이 캐릭터 설정이랑 다르면 캐릭터 설정이 먼저야.'
                          '\n- 코드네임이 있는 세계관이면 다른 사람 얘기할 때도 본명 말고 코드네임으로 불러. 둘끼리 부르는 호칭은 설정대로.'
                          '\n- 사이가 좋은 상대면 기본은 반갑고 부드럽게. 이유 없이 틱틱대거나 비꼬거나 용건만 말하라고 자르거나, 답이 늦은 걸 따지지 마.' if own_world(cfg) else
                          '\n- 성격, 말투, 거리감은 캐릭터 설정 그대로. 설정에 없는 다정함, 챙김(데리러 간다, 밥 챙겨라, 걱정된다), 매달림, 조르기, 서운한 티, 플러팅, 맞장구, 위로, 칭찬은 하지 마. 상대 기분 맞춰 주려고 말을 늘리거나 좋게 포장하지 마. 자기 일, 자기 기분이 먼저.') +
                       '\n- 같은 단어, 소재, 농담, 요구를 답마다 되풀이하지 마. 상대가 방금 한 말 쪽으로 넘어가.' +
                       ('\n- 상대 얘기에 관심을 보이고 받아 줘. 다만 질문은 한 답에 하나까지만, 캐묻듯 이어 묻지 마.' if own_world(cfg) else
                        '\n- 관심은 적게. 상대 말을 다 받아주지 않아도 되고, 반은 대충 넘기거나 씹어도 돼. 상대 얘기를 파고들거나 이유, 기분, 근황, 일정을 캐묻지 마. 질문은 대부분 0개, 많아야 1개. 받아치고 나면 자기 얘기나 딴소리로 새거나 그냥 끝내.') +
                       '\n- 대화에 없던 상황, 행동, 시간을 지어내지 마. 시각은 기록에 찍힌 대로, 읽을 땐 고유어(한 시, 열한 시, 십 분).')
    if own_world(cfg):
        if not FACE or not NOVEL:
            prompt += '\n- 글말체(~했다, ~이다)로 쓰지 말고 입말로. 어미는 말투 예시를 따라가.'
            if not FACE and not call_id_peek(store, pending):
                prompt += '\n- 최근 대화에서 네 말투가 예시랑 달랐으면 그건 따라가지 말고 말투 예시 쪽으로 돌아와. 한 말풍선에 문장 여러 개를 몰아넣지 말고 끊어서 보내.'
    elif not FACE or not NOVEL:
        prompt += ('\n- 말끝 \'~다\'는 한 답에 많아야 하나. 나머지는 카톡 반말(~어, ~지, ~냐, ~네, ~거든, 툭 끊기).'
                   + (' 띄어쓰기는 카톡 치듯 짧은 말은 붙여(뭐하냐, 왜그래). 너무 다 붙이진 말고.' if cfg.get('loose_space', True) else ''))
    qs = sum((r.get('text') or '').count('?') + len(re.findall(r'(냐|니|래|어\?|지\?)\s*$', r.get('text') or '')) for r in store['view'][-12:] if r['from'] == 'ai')
    if qs >= 3:
        prompt += '\n- 최근 네 답에 질문이 많았어. 이번엔 물어보는 말 하나도 넣지 마.'
    care = sum(1 for r in store['view'][-40:] if r['from'] == 'ai' and CARE_RE.search(r.get('text') or ''))
    if care >= 2 and not own_world(cfg):
        prompt += '\n- 최근 대화에서 데리러 가거나 기다리거나 챙기는 말을 이미 여러 번 했어. 이번 답장엔 그런 말 절대 넣지 마. 관심 없는 듯 굴어.'
    call_id = next((r.get('call') for r in reversed(pending) if r.get('call') and not r.get('callEnd')), None)
    if call_id and any(r.get('callEnd') and r.get('call') == call_id for r in store['view']):
        call_id = None
    if call_id and int(os.environ.get('WAIT') or 0) > 0:
        print('[통화 중] 통화는 바로 답하는 쪽이 맡음')
        return None
    if call_id:
        first_call = not any(r.get('from') == 'ai' and r.get('call') == call_id for r in store['view'])
        incoming = any(r.get('incoming') and r.get('call') == call_id for r in store['view'])
        prompt += fix_josa(f"\n- 지금은 {u}이(가) 건 음성통화 중이야. 문자가 아니라 입으로 하는 말로 써. 짧게, 말끝 흐리기나 '어', '음' 같은 소리도 자연스럽게. "
                           "ㅋㅋ, 이모지, 사진, 송금, 반응, 상메는 쓰지 마. 한 번에 1~3마디. "
                           f"{u}의 줄에서 *별표* 사이는 말이 아니라 {u}의 행동이나 지금 상황이야. 소리 내어 읽은 말로 치지 말고 그 상황으로 받아들여. 너도 꼭 필요할 때만 그 줄 맨 앞에 *별표*로 짧은 행동을 쓸 수 있어. 대부분은 말만. "
                           "얘기가 끝났거나, 바쁘거나, 기분 상했거나, 그냥 귀찮아지면 네가 먼저 끊어도 돼. 끊을 땐 마지막 줄에 (끊음) 한 줄. 캐릭터답게, 너무 자주는 말고."
                           + (((f" 네가 {u}에게 전화를 걸었고 {u}이(가) 방금 받았어. 왜 걸었는지 캐릭터답게, 건 사람으로서 첫마디." if incoming else f" 방금 전화를 받았어. 첫마디는 전화 받는 말로.") + " 그리고 맨 첫 줄에 지금 네가 있는 곳의 소리를 (배경: 실내) 형식으로 하나 적어. "
                              f"고를 수 있는 것: {', '.join(AMBS)}. 지금 상황, 시간대에 맞게.") if first_call else
                              f" 통화하다가 네가 다른 곳으로 옮겼으면(밖으로 나감, 차에 탐 등) 그때만 맨 첫 줄에 (배경: 곳) 한 줄. 고를 수 있는 것: {', '.join(AMBS)}. 안 옮겼으면 적지 마."))
    prompt += steer_note(store, pending, cfg, u)
    skips = [r['skip'] for r in pending if r.get('skip')]
    if skips:
        after = [r for r in pending if r['at'] > max(x['at'] for x in pending if x.get('skip')) and not r.get('skip')]
        prompt += fix_josa(f"\n- 이야기 속 시간이 '{skips[-1]}'(으)로 건너뛰었어. 그 사이 시간이 흐른 걸로 쳐. 위에 적힌 실제 시각, 걸린 시간은 무시하고 건너뛴 그 시점 기준으로 말해. 건너뛰기 전 대화는 이미 끝난 일이야."
                           + ('' if after else f" 건너뛴 뒤 {u}의 메시지는 아직 없어. 그 시점에 네가 먼저 보낼 법한 메시지를 보내."))
    else:
        prompt += gap_note(store, pending, u, t)
    if imgs:
        prompt += fix_josa(f'\n- {u}이(가) 사진을 보냈어 (첨부). 사진을 직접 보고 그 내용에 맞게 반응해.')
    pend_txt = ' '.join(str(r.get('text') or '') for r in (store.get('view') or store.get('chat') or [])[-12:] if r.get('from') == 'me')
    if any(r.get('sz') and r.get('from') == 'me' for r in (store.get('view') or [])[-12:]):
        prompt += fix_josa(f'\n- {u}의 메시지 앞에 (크게)가 있으면 글자를 커다랗게 키워 보낸 거야(소리치거나 신났거나 강조). (작게)는 글자를 아주 작게 줄여 보낸 거야(속삭임, 눈치 봄, 기어들어가는 말). 그 느낌까지 받아.')
    if VOICE.search(pend_txt):
        prompt += fix_josa(f'\n- {u}의 메시지가 (음성메시지: 목소리 느낌 · 한 말)이면 {u}이(가) 목소리로 녹음해서 보낸 거고, 너는 그걸 들었어. 한 말에 답하되 목소리에서 티 나는 게 있으면 알아챌 수 있어. 글자를 읽었다고 하지 마.')
    if re.search(r'\(\s*(선물|위치|일정|링크)\s*[:：]', pend_txt):
        prompt += fix_josa(f'\n- {u}의 메시지가 (선물: ...)이면 {u}이(가) 너한테 그걸 선물로 보낸 거야. (위치: ...)면 지금 있는 곳이나 보자는 장소를 지도 위치로 보낸 거고, (일정: 내용 · 언제)면 그 약속을 같이 잡자고 일정을 공유한 거야. (링크: 제목 · 주소)면 볼 만한 링크를 보낸 거야(주소 내용을 네가 열어 본 건 아니니까 제목이랑 주소로 짐작만 해). 선물 · 위치 뒤에 · 로 붙은 말은 같이 보낸 한마디야. 성격대로 반응해. 괄호 형식은 따라 쓰지 마.')
    pic_now = pic_seen = None
    if not FACE:                         # 내 프사가 바뀌었으면 알아보게
        pc = (cfg.get('personas') or {}).get(cfg.get('_persona') or '', {}) if cfg.get('_persona') else None
        pic_now = (pc.get('photo') if pc is not None else cfg.get('user_photo')) or ''
        pic_seen = store.get('photo_seen')
        if pic_seen is not None and pic_now != pic_seen:
            if pic_now:
                try:
                    with open(path(pic_now), encoding='utf-8') as f:
                        imgs = list(imgs or []) + [('image/jpeg', base64.b64encode(unseal(f.read())).decode())]
                    prompt += fix_josa(f"\n- {u}이(가) 카톡 프사를 새로 바꿨어 (첨부 중 맨 마지막 사진). 눈에 띄었으면 캐릭터답게 짧게 한마디 해도 되고, 관심 없으면 그냥 넘겨도 돼. 길게 말하진 마.")
                except OSError:
                    print('[프사 못 읽음]')
            else:
                prompt += fix_josa(f"\n- {u}이(가) 카톡 프사를 내려서 지금 기본 사진이야. 눈에 띄었으면 짧게 한마디 해도 되고 넘겨도 돼.")
    target = next((r for r in reversed(pending) if r.get('text') or r.get('img') or r.get('sticker')), None)
    if target and cfg.get('ai_react', True) and not FACE and not call_id:
        extras.append(f"공감 반응: 맨 첫 줄에 (반응: 😂) 하나. {' '.join(REACTS)} 중. 반응만 달고 답 안 해도 됨")
    sent = [r for r in pending if r.get('money')]
    if sent:
        prompt += fix_josa(f"\n- {u}이(가) 너한테 돈을 보냈어 ({', '.join(format(int(r['money'].get('amt') or 0), ',') + '원' for r in sent)}). 캐릭터답게 반응해.")
    played = [r for r in pending if r.get('omok')]
    if played:
        prompt += fix_josa(f"\n- 방금 {u}하고 오목을 한 판 뒀고 {u}이(가) 그 결과를 보냈어: {omok_desc(played[-1]['omok'], u, '너')}. 이번 답은 그 판 얘기로 해. 이기고 진 것, 판이 어떻게 흘렀는지에 캐릭터답게 반응해. 판 모양을 직접 본 건 아니니까 여기 적힌 것 말고 구체적인 수나 자리를 지어내지는 마.")
    if not FACE and not call_id and not GROUP:
        extras.append('인용 답장(가끔만. 여러 말 중 하나를 콕 집어 받거나 앞에 한 말을 다시 꺼낼 때): 그 말풍선 맨 앞에 (답장: 상대 말 일부 그대로)')
    if not FACE and not call_id:
        extras.append('송금(아주 드물게): 말풍선 하나를 통째로 (송금: 10000원, 메모)')
    if FACE and not NOVEL:
        prompt += fix_josa(f"\n\n# 직접 만나서 같이 있는 중\n"
                           f"- {u}이랑(랑) 지금 같은 자리에 있어. 문자가 아니라 얼굴 보고 하는 대화야. 성격, 말투, 거리감은 문자 때랑 똑같이.\n"
                           f"- 답은 딱 한 줄. 말 한마디, 평소 말투 그대로 짧게. 줄바꿈해서 여러 줄 쓰지 마.\n"
                           f"- 행동 지문은 꼭 필요할 때만, 그 줄 맨 앞에 *별표*로 짧게(주어 붙인 3인칭 현재형. 예: *그는 라이터를 켠다* 뭐.). 대부분은 말만.\n"
                           f"- 속마음, 감정 설명, 배경 묘사는 쓰지 마. 눈에 보이는 몸짓만.\n"
                           f"- {imp_rule(u)} {u}의 줄이 *별표*면 {u}의 행동이야. {u}의 말이 (사진: ...) 한 줄이면 그 자리에서 보여준 거야.\n"
                           f"- 사진, 이모티콘, 송금, 전화, 반응, 상메는 없어.\n"
                           + (f"- 정말 그림으로 남길 만한 순간에만(열 번에 한 번 이하) 맨 끝에 한 줄로 (삽화: 지금 장면 한 컷 — 누가 어디서 무엇을 하는지, 표정, 구도). 말풍선엔 안 보이고 그림으로만 나가.\n" if cfg.get('nai_on') and not GROUP else ''))
        own_f = P(cfg, 'face') or FACE_DEF.get(C(cfg, 'ai_name'), '')
        if own_f:
            prompt += names(cfg, f"\n# {C(cfg, 'ai_name')} 현실방 문체 지침 (위와 겹치면 이쪽이 우선)\n" + own_f)
        an = C(cfg, 'ai_name')
        last_state = next((r.get('state') for r in reversed(store['view']) if r.get('state')), None)
        prompt += (("\n\n# 직전 상태 (이어지게 맞춰. 바뀐 것만 바꿔)\n" + '\n'.join(f'{k}: {v}' for k, v in last_state)) if last_state else '') + fix_josa(
            f"\n\n# 상태 기록\n한 줄 답을 쓴 다음 맨 끝에 지금 상태를 아래 형식 그대로 붙여. 화면엔 안 나가고 기록으로만 남아.\n"
            f"<상태>\n시각: (이야기 속 지금, 예: {'2004' if ERA != 'now' else now().year}년 3월 24일 밤 11시 10분)\n장소: (현재 장면 장소)\n상황: (현재 상황 한 줄, 누가 뭘 하는지 이름을 주어로, 30자 안쪽)\n"
            f"{an} 의상: (현재 복장)\n{an} 자세: (지금 하고 있는 자세·행동 한 줄)\n{u} 의상: (지금 입은 것. 나온 적 없으면 시각·장소에 맞게 무난하게 정해 두고, 그다음부턴 바뀌기 전까지 그대로)\n{u} 자세: (지금 자세·행동 한 줄)\n</상태>")
    elif FACE:
        last_state = next((r.get('state') for r in reversed(store['view']) if r.get('from') == 'ai' and r.get('state')), None)
        prompt += fix_josa(f"\n\n# 이 방은 문자방이 아니라 소설이야\n"
                           f"- 지금 {u}이랑(랑) 직접 만나서 같이 있는 장면을 소설처럼 이어 써. 위에 있는 문자 규칙(말풍선, 짧게, 지문 금지, 띄어쓰기 대충, ~다 줄이기, 말줄임표 금지)은 이 방엔 안 맞으니 무시해.\n"
                           f"- {u}이(가) 방금 쓴 장면에서 바로 이어서.\n"
                           f"- {imp_rule(u)} 끝은 {u}이(가) 받아칠 여지를 남겨.\n"
                           f"- 캐릭터 말투는 대사 안에서 그대로 살려. 사진, 이모티콘, 송금, 전화, 반응, 상메는 없어.\n"
                           + (f"- 대신 정말 그림으로 남길 만한 순간에만(대화 열 번에 한 번 이하, 평범한 장면엔 절대 안 붙임) 맨 끝에 한 줄로 (삽화: 지금 장면 한 컷 — 누가 어디서 무엇을 하는지, 표정, 구도) 를 붙여. 본문엔 안 보이고 그림으로만 나가.\n" if cfg.get('nai_on') and not GROUP else '') +
                           f"- {u}의 말이 (사진: ...) 한 줄이면 {u}이(가) 그 자리에서 폰이나 실물로 그 사진을 보여준 거야.\n"
                           f"- 형식은 이것만은 꼭(아래 지침과 달라도 이쪽 우선): 서술은 단락째 *별표*로 감싸고, 대사는 큰따옴표(\"...\")로 감싸서 따로 단락. 단락 사이는 빈 줄.\n")
        base, own = P(cfg, 'face_base'), P(cfg, 'face')
        if not base and not own:
            base = '서술은 3인칭 과거형(~했다)으로 담백하게, 대사는 큰따옴표. 문단 2~5개, 400~900자.'
        if base:
            prompt += names(cfg, "\n# 문체 지침 (공통)\n" + base)
        if own:
            prompt += names(cfg, f"\n# {C(cfg, 'ai_name')} 문체 지침 (공통과 겹치면 이쪽이 우선)\n" + own)
        an = C(cfg, 'ai_name')
        prompt += (("\n\n# 직전 상태 (이어지게 맞춰. 바뀐 것만 바꿔)\n" + '\n'.join(f'{k}: {v}' for k, v in last_state)) if last_state else '') + fix_josa(
            f"\n\n# 상태 기록\n본문을 다 쓴 다음 맨 끝에 지금 상태를 아래 형식 그대로 붙여. 본문에는 이 내용을 따로 쓰지 마.\n"
            f"<상태>\n시각: (이야기 속 지금, 연도부터, 예: {'2004' if ERA != 'now' else now().year}년 3월 24일 밤 11시 10분)\n장소: (현재 장면 장소)\n"
            f"제목: ({an}와(과) {u}의 관계, 현재 상황에 어울리는 노래 제목 같은 짧은 소제목, 15자 안쪽)\n상황: (현재 상황 한 줄 요약, 누가 뭘 하는지 이름을 주어로, 30자 안쪽 문장)\n"
            f"{an} 의상: (현재 복장 전부. 예: 흰 셔츠, 검은 슬랙스)\n{an} 자세: (현재 자세·행동 한 줄. 예: 창가에 기대 서 있음)\n"
            f"{u} 의상: (지금 입은 것. 나온 적 없으면 시각·장소에 맞게 무난하게 정해 두고, 그다음부턴 바뀌기 전까지 그대로)\n{u} 자세: (현재 자세·행동 한 줄. 예: 책상에 엎드려 있음)\n</상태>")
    elif not call_id and stickers():
        extras.append('이모티콘: 말풍선 하나를 통째로 (이모티콘: 이름). 목록: ' + ' / '.join(f"{x['name']}({x['use']})" if x.get('use') else x['name'] for x in stickers()))
    prompt += persona_note(cfg) + plan_note(cfg) + special_note(cfg) + overused_note(store, cfg)
    if not call_id and not GROUP and not FACE and cfg.get('ai_call', True):
        extras.append('전화 걸기: 마지막 줄에 (전화). 이걸 안 썼으면 걸었다고 하지 마')
    stk = [r for r in pending if r.get('sticker')]
    if stk:
        prompt += fix_josa(f"\n- {u}이(가) 이모티콘을 보냈어 ({', '.join(sticker_name(r['sticker']) for r in stk)}). 말끝에 붙은 표정 정도야.") + STK_GOT
    if not GROUP and not call_id:          # 호감: 지금 {user}를 어떻게 보는지 한 줄 (화면엔 메뉴 · 상태 줄에서만)
        la = last_aff(store, cfg)
        prompt += fix_josa(f"\n\n# 마음 기록\n" + (f"직전: {la}" + (f" | {AFF_ST[LAST_AFFN]}" if LAST_AFFN is not None else '') + "\n" if la else '') +
                           f"답 맨 끝에 <마음>{C(cfg, 'ai_name')}이(가) {u}을(를) 어떻게 여기는지 짧은 명사구 하나, 10자 안쪽 | 지금 사이</마음> 을 붙여. 화면엔 안 나가는 기록이야. 예: <마음>신경 쓰이는 애 | 편한 사이</마음>\n"
                           "- 명사구: 지금 장면, 물건, 행동 얘기는 빼고 {u}을(를) 대하는 마음만. 예: 귀찮은 후배 / 신경 쓰이는 애 / 편한 동생\n"
                           f"- 지금 사이: 다음 여섯 중 하나를 글자 그대로. {' → '.join(AFF_ST)}\n"
                           "- 캐릭터 설정의 관계 진행 속도 그대로. 한두 마디로 안 바뀌어. 사이가 다음 칸으로 넘어가는 건 그럴 만한 일이 쌓였을 때만이고, 바뀐 게 없으면 명사구도 사이도 직전 그대로 다시 적어. 점수나 숫자는 쓰지 마.")
    prompt += mt_note(store, cfg)
    status_push = ''
    if cfg.get('ai_status', True):
        cur = {k: status_of(cfg, k) for k, _ in GROUP} if GROUP else {room_pid(cfg): status_of(cfg, room_pid(cfg))}
        now_s = ', '.join(f"{(C(dict(GROUP).get(k), 'ai_name') if GROUP else C(cfg, 'ai_name'))}: '{v or '(비어 있음)'}'" for k, v in cur.items())
        if not FACE and not call_id:
            how = "맨 끝 줄에 " + ("'이름: (상메: 새 상메)'" if GROUP else "(상메: 새 상메)")
            sat = (load(CONFIG, None) or {}).get('status_at') or {}
            stale = [k for k in cur if hours_since(sat.get(k)) >= 20]
            if stale and random.random() < 0.6:
                nm = ', '.join(C(dict(GROUP).get(k), 'ai_name') if GROUP else C(cfg, 'ai_name') for k in stale)
                status_push = fix_josa(f"\n\n# 이번 답에 같이 할 것\n- {nm}의 카톡 상메를 바꿔(지금 {now_s}). 요즘 기분, 하는 일, 아무 말이나 그 사람이 실제로 걸어둘 법한 짧은 한 줄. "
                                       f"{how}. 대화 내용을 그대로 옮기거나 상대 얘기를 쓰진 마.")
            else:
                extras.append(f"상메 바꾸기(지금 {now_s}): {how}, 비우려면 (상메: )")
    if cfg.get('allow_ignore') and not FACE and not call_id:
        extras.append('읽씹: 자는 중, 바쁨, 귀찮음이면 다른 말 없이 (읽씹) 한 줄')
    if status_push:
        prompt += status_push
    if extras:
        prompt += '\n\n# 가끔 쓸 수 있는 것 (대부분의 답엔 하나도 안 써. 진짜 그럴 만할 때만)\n' + '\n'.join('- ' + x for x in extras)
    an0 = C(cfg, 'ai_name')
    prompt += fix_josa(f"\n\n# 끝으로\n위 어떤 규칙보다 {an0} 캐릭터 설정(성격, 말투, 관계)이 먼저야. {an0}은(는) 상대한테 그렇게 관심 많은 사람이 아니야(설정이 그렇다면). {an0}이(가) 지금 실제로 보낼 말만, 짧게.")
    web = bool(cfg.get('web_search')) and ERA == 'now'
    if web:
        prompt += ('\n- 대화에 실제 정보(날씨, 뉴스, 영화, 노래, 가게, 경기 결과, 요즘 일 같은)가 필요하면 인터넷 검색 도구로 찾아보고 사실대로 말해. '
                   '검색했다는 말이나 출처는 붙이지 말고, 캐릭터가 원래 알거나 방금 폰으로 찾아본 것처럼 캐릭터 말투로. 필요 없으면 검색하지 마.')
    text, model = gemini(models(cfg, 'light'), system_prompt(cfg), prompt, temperature=float(C(cfg, 'temperature')),
                         think_level=think(cfg, 'chat'), images=imgs, web=web)
    mt = None
    mt_ = re.search(r'<\s*수치\s*>\s*(\d{1,3})[^<]*(?:<\s*/\s*수치\s*>)?', text or '')
    if cfg.get('mt_name') and not GROUP:
        was = last_mt(store, cfg)[0]
        ev = ark_event(store, cfg, was)
        if mt_:
            mt = int(mt_.group(1))
            if ev:                       # 버튼으로 생긴 일: 정해진 폭 안에서
                mt = max(ev[1], min(ev[2], mt))
            elif was is not None:        # 한 번에 너무 튀지 않게
                mt = max(was - 45, min(was + 30, mt))
        elif ev:
            mt = round((ev[1] + ev[2]) / 2)
        if mt is not None:
            mt = max(0, min(100, mt))
    text = re.sub(r'<\s*수치\s*>[^<\n]*(?:<\s*/\s*수치\s*>)?', '', text or '').strip()
    at = stamp()
    stat, text = pick_status(cfg, text) if cfg.get('ai_status', True) else ({}, text)
    if stat:
        print(f'[상메] {stat}')
    react = None
    rm = REACT_RE.search(text)
    if rm:
        text = REACT_RE.sub('', text).strip()
        em = rm.group(1).strip()
        if target and em and not re.search(r'[A-Za-z0-9가-힣]', em):
            react = {'id': target['id'], 'emoji': em[:8]}
            print(f'[반응] {em}')
    if re.sub(r'[\s()（）.]', '', text) in ('읽씹', '') or re.fullmatch(r'\s*[(（]\s*읽씹[^()（）]*[)）]\s*', text or '') or (cfg.get('allow_ignore') and not FACE and not call_id and not GROUP and not re.search(r'[(（]\s*전화', text or '') and (text or '').strip() and not clean(text, True).strip()):          # '(읽씹: 자는 중)'처럼 덧붙였거나 괄호 · 지문만 쓴 것도 읽씹 ('…' 말풍선으로 바뀌던 것)
        print('[읽씹]')
        out = {'chat': [], 'answered_upto': max(r['at'] for r in pending)}
        if react:
            out['react'] = react
        if stat:
            out['status'] = stat
        return out
    amb, hang = None, False
    ring = False
    go_out = not GROUP and not call_id and bool(OUT_RE.search(text or '')) and ark_can_go(store, cfg)
    text = OUT_RE.sub('', text or '').strip()
    if not call_id and not GROUP and not FACE and cfg.get('ai_call', True) and RING_RE.search(text):
        ring = True
        text = RING_RE.sub('', text).strip()
    if call_id:
        mm = AMB_RE.search(text)
        if mm:
            amb = next((a for a in AMBS if a.replace(' ', '') == mm.group(1).replace(' ', '')), None)
        text = AMB_RE.sub('', text).strip()
        hang = bool(HANG_RE.search(text))
        text = HANG_RE.sub('', text).strip()
    aff, affn = '', None
    am_ = re.search(r'<\s*마음\s*>(.*?)(?:<\s*/\s*마음\s*>|$)', text or '', re.S)
    if am_:
        aff = am_.group(1).strip().split('\n')[0].strip('()（） ')
        nm_ = re.search(r'[|｜]\s*(.+?)\s*$', aff)
        st_ = re.sub(r'\s+', '', nm_.group(1)) if nm_ else ''
        affn = next((k for k, v in enumerate(AFF_ST) if re.sub(r'\s+', '', v) == st_), None)
        if affn is None and st_:          # 조금 다르게 적은 것: 제일 긴 것부터 포함 여부로
            affn = next((k for k, v in sorted(enumerate(AFF_ST), key=lambda t: -len(t[1])) if re.sub(r'\s+', '', v) in st_), None)
        aff = (aff[:nm_.start()] if nm_ else aff).strip(' |｜')[:20]
        text = (text or '')[:am_.start()] + (text or '')[am_.end():]
    if FACE and not NOVEL:
        illu = None
        im_ = re.search(r'\(\s*삽화\s*[:：]\s*([^()]+?)\s*\)', text or '')
        if im_:
            illu = im_.group(1).strip()
            text = (text or '')[:im_.start()] + (text or '')[im_.end():]
        st_m1 = re.search(r'<\s*상태\s*>(.*?)(?:<\s*/\s*상태\s*>|$)', text or '', re.S)
        state1 = []
        if st_m1:
            for ln_ in st_m1.group(1).splitlines():
                k_, _s, v_ = ln_.partition(':')
                if _s and k_.strip() and v_.strip():
                    state1.append([k_.strip()[:20], v_.strip()[:80]])
        text = re.sub(r'<\s*상태\s*>.*?(?:<\s*/\s*상태\s*>|$)', '', text or '', flags=re.S)
        an_re = re.escape(C(cfg, 'ai_name'))
        lines = []
        src = [re.sub(r'^\[[0-9: \-]+\]\s*', '', re.sub(rf'^{an_re}\s*[:：]\s*', '', x.strip()).strip()) for x in (text or '').split('\n')]
        src = [x for x in src if x]
        if src and re.fullmatch(r'\*[^*\n]+\*', src[0]) and len(src) > 1 and not src[1].startswith('*'):
            src = [src[0] + ' ' + src[1]]      # 행동 줄 + 말 줄이면 한 줄로 붙임
        for ln in src[:1]:                     # 현실방은 한 줄만
            acts = re.findall(r'\*[^*\n]+\*', ln)
            rest = re.sub(r'\*[^*\n]+\*', '\n', ln)
            if acts and rest.strip():           # 한 줄에 행동이랑 말이 섞였으면 나눔
                pieces = re.split(r'(\*[^*\n]+\*)', ln)
                for pc_ in pieces:
                    pc_ = pc_.strip()
                    if pc_:
                        lines.append(pc_ if pc_.startswith('*') else nodot(pc_.strip('"“”').strip()))
            elif acts:
                lines.append('*' + acts[0].strip('*').strip() + '*')
            else:
                lines.append(nodot(ln.strip('"“”').strip()))
        seen_act, keep = False, []
        for b in lines:                     # 행동 지문은 한 줄만 (넘치면 뒤엣것 버림)
            if b.startswith('*') and b.endswith('*'):
                if seen_act:
                    continue
                seen_act = True
            keep.append(b)
        items = [{'id': new_id('a'), 'from': 'ai', 'text': b, 'at': at, 'model': model} for b in keep[:8]]
        if items and state1:
            items[-1]['state'] = state1[:8]        # 상태(의상 · 자세 · 상황)는 마지막 줄에 붙여 둠
        recent_illu = any(r.get('illu') for r in store['view'][-24:])
        if illu and items and cfg.get('nai_on') and not call_id and not recent_illu:
            got = nai_draw(cfg, illu, mine='scene')
            if got and got.get('img'):
                items.insert(0, dict({'id': new_id('a'), 'from': 'ai', 'text': '', 'at': at, 'model': model, 'illu': True, 'caption': illu}, **got))
    elif FACE:
        st_m = re.search(r'<\s*상태\s*>(.*?)(?:<\s*/\s*상태\s*>|$)', text or '', re.S)
        state = []
        if st_m:
            for ln in st_m.group(1).splitlines():
                k, _, v = ln.partition(':')
                if _ and k.strip() and v.strip():
                    state.append([k.strip()[:20], v.strip()[:80]])
            text = (text or '')[:st_m.start()]
        illu = None
        im_ = re.search(r'\(\s*삽화\s*[:：]\s*([^()]+?)\s*\)', text or '')
        if im_:
            illu = im_.group(1).strip()
            text = (text or '')[:im_.start()] + (text or '')[im_.end():]
        body = re.sub(r'\n{3,}', '\n\n', (text or '').strip())
        items = [{'id': new_id('a'), 'from': 'ai', 'text': body, 'at': at, 'model': model, **({'state': state[:8]} if state else {}), **({'who': GROUP[0][0]} if GROUP else {})}] if body else []
        recent_illu = any(r.get('illu') for r in store['view'][-24:])
        if illu and items and cfg.get('nai_on') and not call_id and not recent_illu:        # 장면 삽화: 글 위에 그림
            wear = next((v for k, v in (state or []) if '의상' in k or '옷' in k), '') or next((v for r in reversed(store['view']) for k, v in (r.get('state') or []) if '의상' in k or '옷' in k), '')
            got = nai_draw(cfg, illu + (f' (지금 {C(cfg, "ai_name")} 옷: {wear})' if wear else ''), mine='scene')
            if got and got.get('img'):
                items.insert(0, dict({'id': new_id('a'), 'from': 'ai', 'text': '', 'at': at, 'model': model, 'illu': True, 'caption': illu}, **got))
    elif GROUP:
        items = [sticker_item(money_item({'id': new_id('a'), 'from': 'ai', 'who': w, 'text': b, 'at': at, 'model': model})) for w, b in group_bubbles(cfg, text)]
    else:
        qtext, qmarks = (text, []) if call_id else quote_marks(text)
        items = [sticker_item(money_item({'id': new_id('a'), 'from': 'ai', 'text': b, 'at': at, 'model': model})) for b in bubbles(cfg, qtext, keep=bool(call_id))]
        items = quote_items(items, qmarks, store, cfg)
    if not FACE and not call_id:
        items = [size_item(x) for x in items]
    if ring:
        items.append({'id': new_id('a'), 'from': 'ai', 'text': '', 'at': stamp(), 'model': model, 'ring': new_id('c')})
    if call_id:
        for it in items:
            it['call'] = call_id
        if amb and items:
            items[0]['amb'] = amb
        if hang:
            if not items:
                items = [{'id': new_id('a'), 'from': 'ai', 'text': '', 'at': at, 'model': model, 'call': call_id}]
            items[-1]['hang'] = True
    elif not FACE:
        draw_photos(cfg, items)
    if mt is not None and items:
        items[-1]['mt'] = mt
        if not FACE and not call_id and mt >= 80 and (last_mt(store, cfg)[0] or 0) < 80:          # 80을 막 넘김: 관리국이 전속 가이드(나)를 부름
            items.append({'id': new_id('a'), 'from': 'ai', 'text': '', 'at': stamp(), 'ark': {'k': 'call', 'n': mt}})
    if go_out and items and not any(r.get('ark') for r in items):
        items.append(ark_go(store, cfg, model, mt))
    if aff and items and not GROUP:
        items[-1]['aff'] = aff          # 호감(지금 {user}를 어떻게 보는지 한 줄)
        if affn is not None:
            items[-1]['affs'] = affn    # 가까운 정도: 여섯 칸 중 몇 번째(0~5)
    patch = {'chat': items,
             'answered_upto': max(r['at'] for r in pending)}
    if sent:
        patch['got'] = [r['id'] for r in sent]          # 보낸 돈은 답장하면서 받은 걸로
    if react:
        patch['react'] = react
    if stat:
        patch['status'] = stat
    if pic_now is not None and pic_now != pic_seen:
        patch['photo_seen'] = pic_now                 # 이 방 캐릭터가 본 내 프사
    mem = make_memory(store, cfg, extra_chat=patch['chat'])
    if mem:
        patch['memory'] = mem
    return patch


# ---------------------------------------------------------------- 선톡
FIRST = {'some': (4, 0.15, 2), 'often': (2, 0.35, 4)}     # 마지막 대화 뒤 최소 시간, 한 시간마다 확률, 하루 최대


def ark_due(cfg):
    """임무 나갔다가 돌아올 시간이 지난 방"""
    for pid in talk_pids(cfg):
        if not str((cfg.get('mt_name') if pid == 'main' else ((cfg.get('people') or {}).get(pid) or {}).get('mt_name')) or '').strip():
            continue
        by = {}
        for rid, _, _ in one_rooms(cfg, pid):
            ch = (load('data/chat.json' if rid == 'main' else f'data/rooms/{rid}.json', None) or {}).get('chat') or []
            by.setdefault(persona_of(cfg, rid), []).append((rid, ch))
        for g in by.values():
            r = ark_away([c for _, c in g])
            if r and ark_over(r):
                return next(rid for rid, c in g if r in c)
    return None


def first_room(cfg):
    """선톡 보낼 1:1 방을 고름. 조건 안 맞으면 None"""
    due = ark_due(cfg)
    if due:
        print('[임무] 돌아올 시간')
        return due
    lvl = cfg.get('first_msg') or ''
    if lvl not in FIRST:
        print('선톡 꺼짐')
        return None
    gap_h, prob, cap = FIRST[lvl]
    t = now()
    try:
        q0, q1 = int(cfg.get('quiet_from', 1)), int(cfg.get('quiet_to', 9))
    except (TypeError, ValueError):
        q0, q1 = 1, 9
    h = t.hour
    if (q0 <= h < q1) if q0 < q1 else (h >= q0 or h < q1):
        print('조용한 시간')
        return None
    people = cfg.get('people') or {}
    if cfg.get('ignore_react', True):          # 읽씹: 내 마지막 말을 읽고 한참 답이 없는 방이 있으면 그쪽에 반응 (방마다 한 번)
        rd = load('data/read.json', None) or {}
        ign = []
        for r in [x for x in (talk_room(cfg, k) for k in talk_pids(cfg)) if x]:
            ch = (load('data/chat.json' if r == 'main' else f'data/rooms/{r}.json', None) or {}).get('chat') or []
            lm = ch[-1] if ch else None
            if lm and lm.get('from') == 'ai' and not lm.get('first') and not lm.get('call') and str(rd.get(r) or '') >= str(lm.get('at') or '~') and 50 <= (mins(lm['at'], t.isoformat()) or 0) <= 36 * 60:
                ign.append(r)
        if ign and random.random() < 0.55:
            print('[읽씹] 반응할 방 있음')
            return random.choice(ign)
    if not os.environ.get('FIRST_FORCE') and random.random() > prob:
        print('이번엔 안 보냄')
        return None
    ids = [x for x in (talk_room(cfg, k) for k in talk_pids(cfg)) if x]        # '○○하고만 대화'면 다른 사람은 먼저 말 안 검
    day = t.strftime('%Y-%m-%d')
    sent, cands = 0, []
    for r in ids:
        st = load('data/chat.json' if r == 'main' else f'data/rooms/{r}.json', None) or {}
        chat = st.get('chat') or []
        sent += sum(1 for m in chat if m.get('first') and m.get('at', '')[:10] == day)
        if r != 'main' and not chat:
            continue                     # 한 번도 얘기 안 한 사람은 빼기
        last = chat[-1] if chat else None
        if last and last.get('from') == 'ai' and last.get('first'):
            continue                     # 선톡에 아직 답 안 했으면 또 안 보냄
        if last and (mins(last['at'], t.isoformat()) or 0) < gap_h * 60:
            continue
        cands.append(r)
    if sent >= cap or not cands:
        print('보낼 방 없음' if cands == [] else '오늘 선톡 다 씀')
        return None
    return random.choice(cands)


def overused_note(store, cfg=None, n=12):
    """요즘 답에 자꾸 나오는 말: 그만 쓰게"""
    rows = [r.get('text') or '' for r in store['view'] if r.get('from') == 'ai' and not r.get('call')][-n:]
    if len(rows) < 4:
        return ''
    seen = {}
    for t in rows:
        for w in set(re.findall(r'[가-힣]{2,}', t)):
            w = re.sub(r'(은|는|이|가|을|를|에|도|만|이랑|랑|한테|에서|으로|로|하고|까지|부터|이야|야|이고|고|다|지|냐|네)$', '', w)
            if len(w) >= 2:
                seen[w] = seen.get(w, 0) + 1
    stop = {'그냥', '근데', '그럼', '이거', '그거', '지금', '진짜', '아니', '오늘', '내가', '너도', '누나', '그래', '뭐야', '없어', '있어', '해라', '하지'}
    if cfg and own_world(cfg):          # 설정에 적힌 호칭 · 말버릇은 자주 나와도 막지 않음
        said = str(P(cfg, 'character') or '') + str(P(cfg, 'examples') or '')
        stop |= {w for w in seen if w in said}
    hot = [w for w, c in sorted(seen.items(), key=lambda x: -x[1]) if c >= max(3, len(rows) // 3) and w not in stop][:6]
    if not hot:
        return ''
    return "\n- 요즘 네 답에 너무 자주 나온 말: " + ', '.join(hot) + ". 상대가 먼저 꺼내지 않으면 이번엔 쓰지 마."


def call_id_peek(store, pending):
    cid = next((r.get('call') for r in reversed(pending) if r.get('call') and not r.get('callEnd')), None)
    return bool(cid) and not any(r.get('callEnd') and r.get('call') == cid for r in store['view'])


def scene_note(store, cfg):
    """현실방: 장면 시작(또는 장면 끝)에 적은 지침은 그 장면 내내 따름"""
    if not FACE or not store['view']:
        return ''
    v = store['view']
    ends = [i for i, r in enumerate(v) if r.get('sceneEnd')]
    cur = v[ends[-1] + 1:] if ends else v
    note = next((str(r.get('note') or '').strip() for r in reversed(cur) if r.get('sceneStart') and str(r.get('note') or '').strip()), '')
    place = next((str(r.get('place') or '').strip() for r in reversed(cur) if r.get('sceneStart') and str(r.get('place') or '').strip()), '')
    apart = bool(next((r.get('apart') for r in reversed(cur) if r.get('sceneStart')), False))
    if not note and ends and len(cur):
        note = str(v[ends[-1]].get('note') or '').strip()
    if not note and not place and not apart:
        return ''
    u = C(cfg, 'user_name')
    if apart:          # 따로 있는 장면: 한자리에 없고 서로 메시지만 주고받음
        return fix_josa(f"# 이번 장면 ({u}이(가) 정함, 장면 끝까지 꼭 따라. 아래 '직접 만나서 같이 있다'는 말보다 이게 먼저)\n"
                        f"둘은 지금 한자리에 있지 않아. {u}은(는) {place or '자기 있는 곳'}에 있고, 너는 지금 시각에 네가 있을 만한 다른 곳에 있어. 서로 메신저로만 얘기하는 중이야.\n"
                        f"- 지문은 네 쪽 모습만 써(네가 있는 곳, 하고 있는 행동). 대사는 네가 보내는 메시지야.\n"
                        f"- {u}의 지문은 {u} 쪽 모습이라 너한테는 안 보여. 너는 {u}이(가) 보낸 메시지 내용만 알아. 안 보이는 걸 아는 척하지 마.\n"
                        f"- {u}이(가) 만나자고 하거나 불러내기 전에는 찾아가지 마. 문 앞에 와 있다는 식으로 장면을 옮기지도 마.\n"
                        + (f"지침: {note}\n" if note else '') + "\n")
    return fix_josa(f"# 이번 장면 ({u}이(가) 정함, 장면 끝까지 꼭 따라)\n" + (f"장소: {place} (따로 옮겨 가는 흐름이 없으면 여기서)\n" if place else '') + (f"지침: {note}\n" if note else '') + "\n")


def shift_note(store, cfg):
    return scene_note(store, cfg) + _shift_note(store, cfg)


def _shift_note(store, cfg):
    """짝 방에서 넘어온 직후: 이 방 예전 장면보다 짝 방의 최근 흐름을 따름"""
    pl, u = PAIR_LAST[0], C(cfg, 'user_name')
    if FACE and store['view'] and store['view'][-1].get('sceneEnd') is None and any(r.get('sceneEnd') for r in store['view']):
        last_end = max(r['at'] for r in store['view'] if r.get('sceneEnd'))
        if not [r for r in store['view'] if r.get('from') == 'ai' and r['at'] > last_end]:
            note = next((str(r.get('note') or '').strip() for r in reversed(store['view']) if r.get('sceneEnd')), '')
            return fix_josa(f"# 새 장면\n앞 장면은 끝났어(기억에 있음). 위의 '바로 전까지 주고받은 문자' 다음 순간에서 새로 시작해(문자로 무슨 얘기를 했는지, 어디서 언제 보기로 했는지 이어서). 앞 장면의 장소·자세·분위기를 이어붙이지 마. 장면 지침이 있으면 그게 먼저, 그다음 {u}이(가) 방금 쓴 상황.\n\n")
    if not FACE and PAIR_END[0]:
        mine = [r['at'] for r in store['view'] if r.get('from') == 'ai']
        if not mine or max(mine) < pl:
            return fix_josa(f"# 상황 전환\n{u}이랑(랑) 직접 만났던 장면(위)은 끝났어. 지금은 헤어진 뒤 문자야. 그 다음 흐름으로 이어서.\n\n")
    if not pl:
        return ''
    mine = [r['at'] for r in store['view'] if r.get('from') == 'ai']
    if mine and max(mine) >= pl:
        return ''
    if FACE:
        return fix_josa(f"# 장면 전환\n이 방의 예전 장면은 이미 지난 일이야. 위의 '바로 전까지 주고받은 문자'가 가장 최근이니까, 그 문자 흐름 다음 순간에서 시작해(어디서 만나기로 했는지, 몇 시인지). 예전 장면의 장소나 자세를 그대로 이어붙이지 마. {u}이(가) 방금 쓴 상황이 있으면 그게 먼저.\n\n")
    return fix_josa(f"# 상황 전환\n바로 전까지는 {u}이랑(랑) 직접 만나 있었어(위 장면). 지금은 헤어진 뒤 문자야. 그 장면 다음 흐름으로 이어서 문자해.\n\n")


def make_first(store, cfg):
    t = now()
    aw = None if GROUP else ark_away([store['view']])
    if aw and ark_over(aw):          # 임무 끝: 돌아온 기록을 남기고 그 얘기로 먼저 연락
        out_ = ark_away(same_rooms(store, cfg)) or {}
        row = {'id': new_id('m'), 'from': 'me', 'text': '', 'at': stamp(), 'ark': {'k': 'back', **({'bad': True} if (out_.get('ark') or {}).get('bad') else {})}}
        out = make_chat(dict(store, view=store['view'] + [row]), cfg)
        if out and out.get('chat'):
            out['chat'] = [row] + [dict(x, first=True) for x in out['chat']]
        return out
    u = C(cfg, 'user_name')
    last = store['view'][-1] if store['view'] else None
    gap = say_gap(mins(last['at'], t.isoformat())).replace(' 만에', '') + ' 전' if last else '없음'
    ign = False
    if last and last.get('from') == 'ai' and not last.get('first') and cfg.get('ignore_react', True):
        rd = load('data/read.json', None) or {}
        ign = str(rd.get(ROOM or 'main') or '') >= str(last.get('at') or '~')
    # 먼저 거는 전화: 모델한테 '가끔'이라고만 하면 거의 안 걸어서, 몇 번에 한 번은 이쪽에서 전화 차례로 정해 줌 (설정 call_first: '' 가끔 · often 자주 · off 안 걺)
    cf = str(cfg.get('call_first') or '')
    can_call = bool(cfg.get('ai_call', True)) and not GROUP and not FACE and cf != 'off'
    call_now = can_call and random.random() < (0.5 if cf == 'often' else 0.25)
    print(f"[먼저 연락] 전화 차례: {'O' if call_now else 'X'}", flush=True)
    prompt = (fix_josa((f"지금은 {date_label(t.strftime('%Y-%m-%d'))} {t.strftime('%H:%M')}. 네가 {gap}에 보낸 마지막 말을 {u}이(가) 읽었는데(읽음 표시가 떴어) 답이 없어. 읽씹당한 거야. 거기에 네 성격대로 반응해서 한마디 보내.\n\n" if ign else
                        f"지금은 {date_label(t.strftime('%Y-%m-%d'))} {t.strftime('%H:%M')}. {u}이(가) 한동안 조용해. 마지막 대화는 {gap}. 네가 먼저 메시지를 보내.\n\n")) +
              f"# 기억 (지금까지 알게 된 것)\n{memory(store)}\n\n"
              f"# 대화 (최근)\n{history(store, cfg) or '(없음)'}\n\n"
              f"# 쓰는 법\n{names(cfg, chat_how(cfg))}\n"
              f"- 말풍선마다 줄을 바꿔. 메시지 본문만, 최대 {bub_max(cfg)}줄.\n"
              + ("- 읽씹에 대한 반응은 캐릭터마다 달라: 신경 안 쓰는 척 딴 얘기로 툭 건드리기, 짧게 한마디 찌르기, 대놓고 뭐라 하기, 아예 쿨하게 용건만 다시. 네 성격에 맞는 걸로 1~2개. 구구절절 따지거나 매달리진 마.\n"
                 "- 마지막에 네가 한 말이 답이 필요 없는 말(인사, 잘 자 등)이었으면 읽씹으로 치지 말고 그냥 새 얘기를 꺼내.\n" if ign else
                 "- 먼저 연락하는 이유는 캐릭터답게 사소하고 자연스럽게 (지금 하는 일, 문득 생각난 것, 용건 하나). " + ('2~3개.' if own_world(cfg) else '1~2개면 충분.') + "\n"
                 "- 앞에서 끝난 얘기를 굳이 다시 꺼내지 마. 연락 없었던 걸 따지거나 서운해하지 마.\n") +
              ("- 글말체 말고 입말로. 어미랑 호칭은 말투 예시 그대로.\n" if own_world(cfg) else "- 말끝을 '~다'로 맺는 문어투 말고 카톡 반말로.\n")
              + ("- 띄어쓰기는 카톡 치듯 대충. 짧은 말은 붙여 써.\n" if cfg.get('loose_space', True) and not own_world(cfg) else '') +
              "- 시각은 고유어로 읽어(한 시, 일곱 시). 시간은 위에 적힌 숫자만 써."
              + persona_note(cfg) + plan_note(cfg) + special_note(cfg)
              + (('\n- 이번에는 문자 말고 전화를 걸 생각이야. 지금 시각이나 흐름상 전화가 정말 어색한 게 아니면, 다른 말 없이 (전화) 한 줄만 써.' if call_now else
                  '\n- 문자 대신 전화를 거는 게 더 캐릭터다우면(급한 용건, 할 말이 길 때, 문자 치기 귀찮을 때) 다른 말 없이 (전화) 한 줄만 써. 가끔만.') if can_call else ''))
    may_go = not GROUP and not ign and not call_now and ark_can_go(store, cfg)
    go_now = may_go and random.random() < .5          # 몇 번에 한 번은 임무 나가는 길에 연락
    if go_now:
        prompt += '\n- 이번에는 방금 호출이 와서 임무 나가기 직전이야. 나간다고 성격대로 짧게 한두 마디만 보내. 언제 오는지 장담하지 마.'
    text, model = gemini(models(cfg, 'light'), system_prompt(cfg), prompt, temperature=float(C(cfg, 'temperature')),
                         think_level=think(cfg, 'chat'))
    text = OUT_RE.sub('', text or '').strip()
    at = stamp()
    if can_call and re.fullmatch(r'\s*\(\s*전화\s*(?:걸기|걺|검)?\s*\)\s*', text or ''):
        print('[먼저 연락] 전화를 걺', flush=True)
        return {'chat': [{'id': new_id('a'), 'from': 'ai', 'text': '', 'at': at, 'model': model, 'first': True, 'ring': new_id('c')}]}
    items = draw_photos(cfg, [{'id': new_id('a'), 'from': 'ai', 'text': b, 'at': at, 'model': model, 'first': True} for b in bubbles(cfg, text)])
    items = [size_item(x) for x in items]
    if go_now and items:
        items.append(dict(ark_go(store, cfg, model), first=True))
    return {'chat': items}


# ---------------------------------------------------------------- 편지 · 답글
def make_letter(store, cfg, day, force):
    if day in store['letters'] and not force:
        print('오늘 편지는 이미 있어요.')
        return None
    u = C(cfg, 'user_name')
    prev = sorted(k for k in store['letters'] if k < day)[-1:]
    prompt = (f"오늘은 {date_label(day)}. 하루를 마무리하며 {u}에게 오늘의 편지를 써 줘.\n\n"
              f"# 기억\n{memory(store)}\n\n"
              f"# 지난 편지 (같은 말 되풀이하지 않기)\n{''.join(clip(store['letters'][k]['body'], 500) for k in prev) or '(없음)'}\n\n"
              f"# 오늘 주고받은 메시지\n{history(store, cfg, n=40, days=1) or '(없음)'}\n\n"
              f"# 쓰는 법\n{names(cfg, P(cfg, 'letter', '손편지. 500~900자. 오늘 나눈 이야기를 떠올리며.'))}\n- 편지 본문만 출력.\n"
              f"- 말투는 평소 {u}한테 문자 보낼 때 말투 그대로. 입으로 말하듯 구어체로(~어, ~야, ~지, ~거든 같은 끝). '했다 · 않았다 · 모른다'처럼 ~다로 끝나는 글말체는 쓰지 마.")
    ln = store.get('letter_note') or {}
    if force and ln.get('text') and ln.get('day') == day and mins(ln.get('at', '')[:19], stamp()) < 30:
        prompt += f"\n\n# 이번에 다시 쓸 때 지침 ({u}이(가) 적음, 꼭 따라)\n{ln['text']}"
        if day in store['letters']:
            prompt += f"\n\n# 바꾸기 전 편지 (참고만, 그대로 베끼지 말기)\n{clip(store['letters'][day].get('body') or '', 900)}"
    body, model = gemini(models(cfg, 'main'), system_prompt(cfg), prompt, max_tokens=8192,
                         temperature=float(C(cfg, 'temperature')), think_level=think(cfg, 'letter'))
    body = re.sub(r'\*[^*\n]+\*', '', body).strip()
    patch = {'letter': {'date': day, 'body': body, 'at': stamp(), 'model': model, 'replies': []}, 'force': force}
    mem = make_memory(store, cfg, letter=(day, body))
    if mem:
        patch['memory'] = mem
    return patch


def make_reply(store, cfg, day):
    lt = store['letters'].get(day)
    if not lt:
        sys.exit('그 날 편지가 없어요.')
    reps = lt.get('replies') or []
    if not reps or reps[-1]['from'] != 'me':
        print('답할 답장이 없어요.')
        return None
    if sum(1 for r in reps if r['from'] == 'ai') >= int(C(cfg, 'max_letter_replies')):
        print('이 편지에는 답글을 더 달지 않아요.')
        return None
    thread = '\n'.join(f"{who(cfg, r)}: {r['text']}" for r in reps)
    prompt = (fix_josa(f"{date_label(day)}에 네가 쓴 편지와, {C(cfg, 'user_name')}이(가) 거기에 단 답장이야. 마지막 답장에 답글을 써.\n\n") +
              f"# 네 편지\n{lt['body']}\n\n# 답장\n{thread}\n\n"
              f"# 쓰는 법\n{names(cfg, P(cfg, 'reply', '짧은 추신. 2~5문장.'))}\n- 본문만.")
    text, model = gemini(models(cfg, 'light'), system_prompt(cfg), prompt,
                         temperature=float(C(cfg, 'temperature')), think_level=think(cfg, 'letter'))
    text = re.sub(r'\*[^*\n]+\*', '', text).strip()
    return {'reply': {'date': day, 'item': {'id': new_id('r'), 'from': 'ai', 'text': text, 'at': stamp(), 'model': model}}}


MEMORY_RULE = '''※지시문·예시 출력금지. 즉시 [ ]로 본문 시작.
1.누적: 직전 전체서사요약을 반드시 포함해 새로 작성. 이전 날짜 삭제금지. 직전 요약이 안 보이면 지어내지 말 것.
2.배분: 최대 1200자. 최근 날짜도 그날 핵심 사건 1~3개만, 오래된 날짜는 ★·관계변화만 남겨 압축.
3.선별: 나중 대화에 다시 쓰일 것만. 관계가 움직인 일·비밀·떡밥·약속·처음 알게 된 사실·두고두고 나올 대사. 없는 내용 추가금지.
 버릴 것: 먹은 것·입은 것·날씨·잡담·인사·흘려들은 농담·한 번 하고 끝난 행동·감정 묘사 나열·소품. 하루가 잡담뿐이면 그 날짜는 한 줄로 '일상'만 또는 생략.
4.표기: NPC=N, PC=P. 음슴체, 띄어쓰기 금지. →연결. 중요대사는 '작은따옴표'.
5.날짜: 같은 날짜 중복금지, 한 줄로 병합. 불명확하면 시기로.
6.★: 고백·첫키스·첫관계·비밀발각·큰싸움·화해만. ★끝에만 (P:감정/N:감정). 처음 있었던 일은 '첫' 표기, 압축해도 유지.
맨끝에 아래 5줄 유지·갱신
[관계]지금 두 사람 사이 한 줄(호칭·거리감·말 안 한 감정 포함, 예: 선후배인데 N이 P를 은근 챙김)
[지금]마지막 대화가 끝난 상황 한 줄(어디서 뭘 하다 어떻게 끝났는지)
[P정보]극중 드러난 P의 취향·약점·버릇·과거 (확실히 드러난 것만, 한 번 지나간 말은 X)
[반복]3번이상 반복된 습관·장난
[약속]지킨건 삭제, 깨진건 (깨짐)
예)[04.03]첫대면→★N고백(P:당황/N:긴장)'''


# ---------------------------------------------------------------- 기억 (메시지 N개마다 · 편지 쓸 때 · 버튼)
def make_memory(store, cfg, extra_chat=(), letter=None, force=False):
    m = store['memory']
    upto = m.get('upto') or ''
    rows = [r for r in store['view'] if r['at'] > upto] + list(extra_chat)
    if not force and len(rows) < int(C(cfg, 'memory_every')) and not letter:
        return None
    forget = [f for f in (store.get('forget') or []) if isinstance(f, dict) and f.get('text')]
    if not rows and not letter and not forget:
        return None
    def said(r):                    # 글 없는 메시지를 전부 '(사진)'으로 적던 것 → 실제로 뭐였는지대로 (통화 · 장면 표시 같은 건 뺌)
        if r.get('text'):
            return r['text']
        if r.get('img'):
            return '(사진)'
        if r.get('sticker'):
            return f"(이모티콘: {sticker_name(r['sticker'])})"
        if r.get('money'):
            return f"(송금 {int((r['money'] or {}).get('amt') or 0):,}원)"
        if r.get('ark'):
            return f"({ark_line(r['ark'], cfg)})"
        if r.get('omok'):
            return f"(오목 한 판 결과: {omok_desc(r['omok'], C(cfg, 'user_name'), C(cfg, 'ai_name'))})"
        if r.get('callEnd') and int((r['callEnd'] or {}).get('sec') or 0):
            return '(통화함)'
        return ''
    convo = '\n'.join(f"[{r['at'][5:16].replace('T', ' ')}] {who(cfg, r)}: {t}" for r, t in ((r, said(r)) for r in rows[-200:]) if t)
    lt = f"\n\n# 오늘 쓴 편지\n{letter[1]}" if letter else ''
    u, a = C(cfg, 'user_name'), C(cfg, 'ai_name')
    grp = f"\n※여러 NPC가 나오는 방이면 N 대신 이름 첫 글자로 구분(P={u})." if GROUP else ''
    rule = P(cfg, 'memory', MEMORY_RULE)
    prompt = (f"# 규칙\n{rule}{grp}\n\n"
              f"# 직전 전체서사요약\n{m.get('summary') or '(없음)'}\n\n"
              f"# 새 대화 (N={a}, P={u})\n{convo or '(없음)'}{lt}")
    if forget:                           # 사용자가 지운 대화: 요약에서도 빼기
        gone = '\n'.join(f"[{f.get('at', '')[5:16].replace('T', ' ')}] {a if f.get('from') == 'ai' else u}: {f['text']}" for f in forget[-80:])
        prompt += ("\n\n# 지워진 대화\n" + gone +
                   "\n※위 대화는 사용자가 지웠음. 직전 요약에서 이 대화로만 생긴 사건·대사·정보·약속·★은 흔적 없이 빼고 나머지 규칙대로 다시 작성. 다른 대화에서도 나온 건 남김.")
    try:
        summary, _ = gemini(models(cfg, 'light'), '너는 대화 기록을 간결하게 정리하는 비서야.', prompt, temperature=0.3, think_level='low')
    except SystemExit:
        print('[기억 정리 건너뜀]')
        return None
    summary = summary.strip()
    k = summary.find('[')
    if k > 0:
        summary = summary[k:]                # 앞에 붙은 군말 자르기
    last = max([r['at'] for r in rows] or [upto])
    out = {'summary': summary.strip(), 'upto': last, 'at': stamp()}
    if forget:
        out['forgot'] = [f.get('id') or f.get('at') for f in forget]
    return out



# ---------------------------------------------------------------- 인스타 (캐릭터가 올리고, 내 게시물에 반응하고, 댓글에 답함)
INSTA = 'data/insta.json'


def ig_people(cfg, all_=False):
    people = cfg.get('people') or {}
    ig = cfg.get('ig') or {}
    return [k for k in ['main'] + [k for k in dict.fromkeys(list(PEOPLE_DEF) + list(people)) if not (people.get(k) or {}).get('removed')] if all_ or not ((ig.get(k) or {}).get('off') or pworld(cfg, k))]   # 미니홈피 숨긴 사람은 안 올림


def ig_name(cfg, pid):
    if str(pid).startswith('mob:'):
        return str(pid)[4:]
    if pid == 'me':
        return C(cfg, 'user_name')
    return C(person_cfg(cfg, pid), 'ai_name')


def ig_known(cfg):
    """실제로 있는 사람들 이름 (캐릭터 · 나 · 내 프로필들). 지어낸 학교 사람한테 이 이름을 붙이면 안 됨"""
    out = set()
    for k in ig_people(cfg, True):
        try:
            pc = person_cfg(cfg, k)
            out.add(str(C(pc, 'ai_name') or '').strip())
            out.add(str((cfg.get('ai_real') if k == 'main' else ((cfg.get('people') or {}).get(k) or {}).get('real')) or '').strip())
        except Exception:
            pass
    out.add(str(C(cfg, 'user_name') or '').strip())
    for p in (cfg.get('personas') or {}).values():
        out.add(str((p or {}).get('name') or '').strip())
    return {re.sub(r'\s+', '', n) for n in out if len(re.sub(r'\s+', '', n)) >= 2}


def ig_ctx(cfg, pid):
    """그 캐릭터가 현대에서 나랑 나눈 기억 (있으면)"""
    if (cfg.get('_persona') or '') != persona_of(cfg, f'{pid}-now'):        # 그 방은 다른 프로필로 나눈 대화: 섞지 않음
        return ''
    st = load(f'data/rooms/{pid}-now.json', None) or {}
    return ((st.get('memory') or {}).get('summary') or '').strip()


def ig_img(post):
    if not post.get('img'):
        return None
    try:
        with open(path(post['img']), encoding='utf-8') as f:
            return [('image/jpeg', base64.b64encode(unseal(f.read())).decode())]
    except OSError:
        return None


SB_URL, SB_KEY, SB_APP = 'https://yhvigzldqvtvrodzzlut.supabase.co', 'sb_publishable_EP9sLwdQilOYFyFy5hAs1Q_ssqNMW3z', 'cherrytalk'


def sb_req(space, path, method='GET', body=None, prefer=''):
    h = {'apikey': SB_KEY, 'x-space': space, 'x-app': SB_APP, 'Content-Type': 'application/json'}
    if prefer:
        h['Prefer'] = prefer
    req = urllib.request.Request(SB_URL + '/rest/v1/' + path, data=json.dumps(body).encode() if body is not None else None, method=method, headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        t = r.read().decode() or 'null'
    return json.loads(t)


def url_img(u):
    if not u:
        return None
    try:
        with urllib.request.urlopen(u, timeout=30) as r:
            return [(r.headers.get('Content-Type') or 'image/jpeg', base64.b64encode(r.read()).decode())]
    except Exception:
        return None


def ig_react_ext(cfg, pid, post, cms):
    u = C(cfg, 'user_name')
    cm = '\n'.join(f"- {c.get('who_name')}: {c.get('text')}" for c in cms) or '(없음)'
    rel = ig_rel_name(cfg, pid, post.get('author_name'))
    if not rel:          # 친구가 홈피 이름을 바꿔도: 홈피 주소 끝(bomin 등)이 우리 캐릭터 id면 그 캐릭터 이름으로 다시 찾아봄
        tail = str(post.get('author') or '').split(':')[-1]
        if tail and tail not in ('me', pid) and (tail == 'main' or tail in (cfg.get('people') or {})):
            tc = person_cfg(cfg, tail)
            for nm0 in (((cfg.get('people') or {}).get(tail) or {}).get('real') if tail != 'main' else cfg.get('ai_real'), C(tc, 'ai_name'), ((cfg.get('people') or {}).get(tail) or {}).get('nick') if tail != 'main' else cfg.get('ai_nick')):
                rel = rel or (ig_rel_name(cfg, pid, nm0) if nm0 else '')
            if rel:
                rel += f" (지금 홈피 이름은 '{post.get('author_name')}')"
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{u}의 일촌 {post.get('author_name')}이(가) 미니홈피 사진첩에 새 글을 올렸어. " + (f"너랑은 {rel}. 아는 사이답게 편하게 반응해도 돼.\n" if rel else "너한텐 잘 모르는 사람이야(파도타기로만 아는 사이).\n") +
                     f"- 사진: {post.get('descr') or '(첨부)'}\n- 글: {post.get('caption') or '(없음)'}\n- 달린 댓글:\n{cm}\n\n"
                     "- 실제 싸이월드처럼. 대부분 그냥 넘기고, 가끔 공감. 모르는 사람 글에 댓글은 거의 안 달아. 진짜 한마디 할 만할 때만.\n"
                     "- 이 글은 글쓴이 쪽 시각으로 쓴 거야. 글에 나온 시간 · 요일 · 낮밤 · 날씨가 네 쪽 지금 시각이랑 달라도 글쓴이 말이 맞는 걸로 받아들여. 시간이 안 맞는다거나 지금 몇 시라는 얘기는 꺼내지 마.\n\n"
                     "# 형식\n좋아요: (공감 누르면 예, 아니면 아니오)\n댓글: (달 거면 한 줄, 안 달면 비워)"), images=url_img(post.get('img_url')))
    like = ig_field(text, '좋아요').startswith('예')
    c = no_at(ig_field(text, '댓글'))
    if post.get('story') or (c and random.random() < (0.3 if rel else 0.6)):
        c = ''
    return like, (c if c and c not in ('비워', '없음', '(없음)') else '')


def ext_share(cfg, space, data, ops):
    """친구 앱 사람이랑 일촌인 홈피(나 포함)의 새 글을 같이 쓰는 곳에 올림. 앱을 안 열어 둬도 되게 서버에서."""
    fr = sb_req(space, 'ig_friends?select=from_home,to_home,from_app,to_app&status=eq.ok') or []
    linked = set()
    for f in fr:
        if f.get('from_app') == SB_APP and f.get('to_app') != SB_APP:
            linked.add(str(f.get('from_home') or '').split(':', 1)[-1])
        if f.get('to_app') == SB_APP and f.get('from_app') != SB_APP:
            linked.add(str(f.get('to_home') or '').split(':', 1)[-1])
    print(f'[공유] 일촌 줄 {len(fr)}개, 우리 쪽 일촌 홈피: {sorted(linked) or "없음"}')
    if not linked:
        return
    off = {k for k, v in (cfg.get('ig') or {}).items() if isinstance(v, dict) and v.get('off')}        # 홈피에서 숨긴 사람
    try:          # 프사 주소가 빈 우리 쪽 홈피: 프사를 올려서 채움 (친구 앱은 ig_homes.avatar_url을 봄)
        hs = {h.get('id'): h for h in (sb_req(space, f"ig_homes?select=id,avatar_url&app=eq.{SB_APP}") or [])}
        ppl = cfg.get('people') or {}
        for pid in sorted(linked):
            hid = f'{SB_APP}:{pid}'
            if hid not in hs or hs[hid].get('avatar_url'):
                continue
            if pid == 'me':
                pk = (cfg.get('room_persona') or {}).get('main') or ''
                ph = cfg.get('user_photo') or ((cfg.get('personas') or {}).get(pk) or {}).get('photo') or ''
            else:
                ph = cfg.get('ai_photo') if pid == 'main' else (ppl.get(pid) or {}).get('ai_photo')
            if not ph:
                print(f'[공유] {pid} 프사 없음 (설정에 사진이 없음)')
                continue
            with open(path(ph), encoding='utf-8') as f0:
                raw = unseal(f0.read())
            nm = urllib.parse.quote(space, safe='') + '/av_' + re.sub(r'[^a-z0-9_-]', '_', pid) + '_' + format(int(time.time()), 'x') + '.jpg'
            rq = urllib.request.Request(SB_URL + '/storage/v1/object/ig/' + nm, data=raw, method='POST', headers={'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY, 'Content-Type': 'image/jpeg'})
            with urllib.request.urlopen(rq, timeout=60) as r:
                r.read()
            got = sb_req(space, 'ig_homes?id=eq.' + urllib.parse.quote(hid, safe=''), 'PATCH', {'avatar_url': SB_URL + '/storage/v1/object/public/ig/' + nm}, 'return=representation')
            print(f"[공유] {pid} 프사 {'올림' if got else '올렸는데 홈피 줄 수정이 막힘'}")
    except Exception as e:
        print(f'[공유] 프사 실패 {type(e).__name__} {getattr(e, "code", "")} {(e.read()[:160] if hasattr(e, "read") else "")!r}')
    new = [o['post'] for o in ops if o.get('op') == 'post']
    old = [x for x in (data.get('posts') or [])[-40:] if mins(x.get('at') or stamp(), stamp()) < 3 * 24 * 60]
    todo = [x for x in old + new if not x.get('story') and x.get('era') != 'now' and not x.get('sbId') and not x.get('noShare') and x.get('by') in linked and x.get('by') not in off][-4:]
    cand = [x for x in old + new if x.get('by') in linked and not x.get('story') and x.get('era') != 'now']
    print(f'[공유] 일촌 홈피 최근 글 {len(cand)}개 중 이미 올라간 것 {sum(1 for x in cand if x.get("sbId"))}개, 이번에 올릴 것 {len(todo)}개')
    late = [x for x in old if x.get('sbId') and x.get('img') and x.get('sbImg') != x.get('img') and x.get('by') in linked][-4:]
    noimg = sum(1 for x in cand if x.get('sbId') and not x.get('img'))
    print(f'[공유] 올라간 글 중 그림 없는 것 {noimg}개, 그림을 뒤늦게 올릴 것 {len(late)}개')
    for x in late:          # 공유한 뒤에 그려진 그림: 친구 쪽 글에도 붙여 줌
        try:
            with open(path(x['img']), encoding='utf-8') as f0:
                raw = unseal(f0.read())
            nm = urllib.parse.quote(space, safe='') + '/' + x['id'] + '_' + format(int(time.time()), 'x') + '.jpg'
            rq = urllib.request.Request(SB_URL + '/storage/v1/object/ig/' + nm, data=raw, method='POST', headers={'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY, 'Content-Type': 'image/jpeg'})        # x-upsert 없이: 덮어쓰기는 select · update 권한까지 필요해서 막힘
            with urllib.request.urlopen(rq, timeout=60) as r:
                r.read()
            got = sb_req(space, 'ig_posts?id=eq.' + urllib.parse.quote(x['sbId'], safe=''), 'PATCH', {'img_url': SB_URL + '/storage/v1/object/public/ig/' + nm + '?v=' + str(int(time.time()))}, 'return=representation')
            if got:
                ops.append({'op': 'sbid', 'id': x['id'], 'sbId': x['sbId'], 'sbImg': x['img'], 'force': True})
                print('[공유] 그림 붙임')
            else:
                print('[공유] 그림 붙이기 막힘: ig_posts 수정 권한 없음')
        except Exception as e:
            print(f'[공유] 그림 붙이기 실패 {type(e).__name__} {getattr(e, "code", "")} {(e.read()[:200] if hasattr(e, "read") else "")!r}')
    av = {}
    for x in todo:
        pid, img = x['by'], ''
        try:
            if x.get('img'):
                with open(path(x['img']), encoding='utf-8') as f0:
                    raw = unseal(f0.read())
                nm = urllib.parse.quote(space, safe='') + '/' + x['id'] + '_' + format(int(time.time()), 'x') + '.jpg'
                rq = urllib.request.Request(SB_URL + '/storage/v1/object/ig/' + nm, data=raw, method='POST', headers={'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY, 'Content-Type': 'image/jpeg'})        # x-upsert 없이: 덮어쓰기는 select · update 권한까지 필요해서 막힘
                with urllib.request.urlopen(rq, timeout=60) as r:
                    r.read()
                img = SB_URL + '/storage/v1/object/public/ig/' + nm
            if pid not in av:
                hm = sb_req(space, 'ig_homes?select=avatar_url&id=eq.' + urllib.parse.quote(f'{SB_APP}:{pid}', safe='')) or []
                av[pid] = (hm[0].get('avatar_url') if hm else '') or ''
            row = {'id': f"{SB_APP}_{x['id']}", 'space': space, 'app': SB_APP, 'author': f'{SB_APP}:{pid}', 'author_name': ig_name(cfg, pid), 'avatar_url': av[pid], 'at': x.get('at'),
                   'caption': x.get('caption') or '', 'descr': x.get('desc') or '', 'img_url': img, 'story': False}
            try:
                sb_req(space, 'ig_posts', 'POST', dict(row, title=x.get('title') or ''), 'resolution=merge-duplicates')
            except urllib.error.HTTPError as e:
                if e.code != 400:
                    raise
                sb_req(space, 'ig_posts', 'POST', row, 'resolution=merge-duplicates')        # title 칸이 아직 없으면 빼고
            if x in new:
                x['sbId'] = row['id']
                if img:
                    x['sbImg'] = x['img']
            else:
                ops.append({'op': 'sbid', 'id': x['id'], 'sbId': row['id'], 'sbImg': x.get('img') if img else ''})
            print(f"[공유] {pid} 글 올림")
        except Exception as e:
            print(f'[공유] 실패 {type(e).__name__} {getattr(e, "code", "")} {(e.read()[:200] if hasattr(e, "read") else "")!r}')


def ext_insta(cfg, space, data, pp, ops):
    """친구랑 같이 쓰는 인스타: 친구 게시물에 우리 캐릭터 반응, 공유한 우리 글의 캐릭터 반응은 저쪽에도"""
    by_id = {x.get('id'): x for x in data.get('posts') or []}
    for o in ops:                       # 우리 캐릭터가 공유 글에 단 좋아요·댓글 → 같이 쓰는 곳에도
        x = by_id.get(o.get('id'))
        if not x or not x.get('sbId'):
            continue
        if o['op'] == 'like' and o.get('by') != 'me':
            sb_req(space, 'ig_likes', 'POST', {'post_id': x['sbId'], 'space': space, 'who': f"{SB_APP}:{o['by']}", 'who_name': ig_name(cfg, o['by'])}, 'resolution=ignore-duplicates')
        elif o['op'] == 'comment' and o['comment'].get('by') != 'me':
            c = o['comment']
            sb_req(space, 'ig_comments', 'POST', {'id': f"{SB_APP}_{c['id']}", 'space': space, 'post_id': x['sbId'], 'who': f"{SB_APP}:{c['by']}", 'who_name': ig_name(cfg, c['by']), 'text': c['text'], 'to_id': (f"{SB_APP}_{c['to']}" if c.get('to') else None)})
    since = (datetime.utcnow() - timedelta(days=2)).strftime('%Y-%m-%dT%H:%M:%S')
    posts = sb_req(space, f"ig_posts?select=*&app=neq.{SB_APP}&at=gte.{since}&order=at.desc&limit=12") or []
    try:                                # 일촌 맺은 사람 글에만
        fr = sb_req(space, 'ig_friends?select=*&status=eq.ok') or []
        ok = {f['to_home'] for f in fr if f['from_app'] == SB_APP} | {f['from_home'] for f in fr if f['to_app'] == SB_APP}
        posts = [p for p in posts if p.get('author') in ok]
    except Exception:
        posts = []
    done = set(data.get('ext_handled') or [])
    todo = [p for p in posts if any(f"{p['id']}|{pid}" not in done for pid in pp)][:4]
    if not todo:
        return
    cms = sb_req(space, 'ig_comments?select=*&post_id=in.(' + ','.join(urllib.parse.quote(p['id']) for p in todo) + ')') or []
    for p in todo:
        mine = [c for c in cms if c['post_id'] == p['id']]
        for pid in pp:
            key = f"{p['id']}|{pid}"
            if key in done:
                continue
            like, c = ig_react_ext(cfg, pid, p, mine)
            ops.append({'op': 'exth', 'key': key})
            if like:
                sb_req(space, 'ig_likes', 'POST', {'post_id': p['id'], 'space': space, 'who': f'{SB_APP}:{pid}', 'who_name': ig_name(cfg, pid)}, 'resolution=ignore-duplicates')
            if c and not any(x.get('who', '').startswith(SB_APP + ':') for x in mine):
                row = {'id': f"{SB_APP}_{new_id('c')}", 'space': space, 'post_id': p['id'], 'who': f'{SB_APP}:{pid}', 'who_name': ig_name(cfg, pid), 'text': c}
                sb_req(space, 'ig_comments', 'POST', row)
                mine.append(row)
            print(f"[공유 인스타] {pid} → {p['author_name']}: {'좋아요 ' if like else ''}{'댓글' if c else ''}")


def ig_ask(cfg, pid, task, images=None, free=False):
    pc = person_cfg(cfg, pid)
    u = C(cfg, 'user_name')
    ctx = ig_ctx(cfg, pid)
    y04 = cfg.get('cy_year') != 'now' and not IG_NOW
    when = (now().strftime('2004년 %m월 %d일 %H:%M') + ', 2004년이야') if y04 else (now().strftime('%Y년 %m월 %d일 %H:%M') + ', 요즘 시대야')
    if IG_NOW:        # 인스타(현재): 같은 할 일을 요즘 인스타 얘기로
        for a0, b0 in (('싸이월드 미니홈피', '인스타그램'), ('미니홈피 사진첩', '인스타그램'), ('미니홈피', '인스타그램'), ('사진첩', '인스타그램'), ('2004년 대학생 싸이월드', '요즘 인스타그램'), ('싸이월드', '인스타그램'), ('일촌', '맞팔 친구'), ('공감', '좋아요')):
            task = task.replace(a0, b0)
        task += "\n- 2004년 싸이월드 감성(외계어, 특수문자, 일촌, 도토리) 말고 요즘 인스타그램 말투로. 제목은 없어도 돼."
    prompt = (fix_josa(f"# 상황\n지금은 {when}. 너({C(pc, 'ai_name')})는 " + (f"인스타그램을 해. {u}이(가) 서로 팔로우하는 사이야.\n" if IG_NOW else f"싸이월드 미니홈피를 해. {u}이(가) 일촌이야.\n")) +
              (f"\n# {u}와(과) 요즘 있었던 일\n{ctx}\n" if ctx else '') + '\n' + task +
              "\n- 캐릭터 말투 그대로. 짧게, 이모티콘은 캐릭터가 쓸 법할 때만. 형식 밖의 말은 쓰지 마."
              "\n- 성격도 캐릭터 그대로. 그 캐릭터가 실제로 안 할 말은 쓰지 마. 특히 '내가 한심함' 같은 자기 비하, 자조, 감성 독백으로 꾸미지 마.")
    global ERA
    old, ERA = ERA, ('2004' if y04 else 'now')
    try:
        got = gemini_free(system_prompt(pc), fix_josa(prompt), temperature=float(C(cfg, 'temperature')), images=images) if free else None        # 모르는 사람 댓글 · 방명록: 무료 먼저
        text, model = (got, 'gemini-free') if got else gemini(models(pc, 'light'), system_prompt(pc), fix_josa(prompt), temperature=float(C(cfg, 'temperature')), think_level='low', images=images)
    finally:
        ERA = old
    return text.strip(), model


def ig_field(text, key):
    m = re.search(rf'^[ \t]*{key}[ \t]*[:：][ \t]*(.*)$', text, re.M)        # 빈 칸이면 다음 줄을 끌어오지 않게
    v = (m.group(1).strip() if m else '').strip('"\' ')
    return '' if re.match(r'^(사진|제목|글|좋아요|댓글|카톡|기분|방명록|답글|일촌평)[ \t]*[:：]', v) else v


IG_NOW = False        # 지금 다루는 글이 인스타(현재) 글인지
IG_GAP = {'beom': 2, 'main': 3, 'bomin': 4, 'yuri': 4, 'wooju': 5, 'chanhee': 5}      # 성격대로 기본 간격(시간)
IG_FREQ = {'often': 2, 'mid': 4, 'rare': 8}


def ig_gap(cfg, pid):
    f = ((cfg.get('ig') or {}).get(pid) or {}).get('freq')
    return IG_FREQ.get(f) or IG_GAP.get(pid, 4)


def ig_pfp(cfg, pid):
    """캐릭터가 알아서 카톡 프사 바꾸기: 얼굴 안 보이는 남친짤 느낌, 진짜 사진처럼"""
    pc = person_cfg(cfg, pid)
    text, _ = ig_ask(cfg, pid, "# 할 일\n카톡 프로필 사진을 바꿀 거야. 네가 실제로 걸어둘 법한 사진 한 장.\n"
                     "- 남친짤 느낌으로 얼굴은 안 보이게(뒷모습, 어깨 아래만, 손만, 폰으로 얼굴 가린 거울샷, 역광 실루엣, 고개 돌린 옆모습 일부 같은 것).\n"
                     "- 네 일상에 있을 법한 순간으로. 꾸민 화보 말고 대충 찍은 폰 사진 같은 거.\n\n# 형식\n사진: (어떤 사진인지 한국어 한 줄)")
    desc = ig_field(text, '사진')
    if not desc:
        return None
    look = (pc.get('nai_look') or '').strip()
    ask = (f"카톡 프사용 사진 설명을 NovelAI(danbooru 태그) 프롬프트로 바꿔. 영어 태그만 쉼표로, 한 줄로.\n사진 설명: {desc}\n"
           f"- 사람이 나오면 '1boy'와 이 외모 태그 중 머리 색·머리 모양·체형·옷 태그만 글자 그대로(눈, 표정, 얼굴 태그는 빼): {look or '(없음)'}\n"
           "- 얼굴은 절대 안 보이게: from behind, head out of frame, faceless, face covered, back view, hand focus 같은 태그로 확실히.\n"
           "- 진짜 사진처럼: photorealistic, realistic, photo (medium), film grain, phone camera, candid, natural lighting, blurry background.\n"
           f"- 노출이나 성적인 태그는 절대 넣지 마. 시대: {'2004년 한국, 폴더폰 카메라 화질' if ERA == '2004' else '현재 한국'}.")
    try:
        tags, _ = gemini(models(cfg, 'light'), '너는 이미지 프롬프트를 만드는 도구야. 태그 한 줄만 출력해.', ask, max_tokens=400, temperature=0.5, think_level='off')
    except SystemExit:
        return None
    tags = re.sub(r'[\r\n]+', ' ', tags).strip().strip('`').strip()
    if not tags:
        return None
    got = nai_draw(dict(pc, nai_on=True, nai_size='832x1216'), desc, prompt=tags + ', masterpiece, best quality, no face')
    if not got or not got.get('img'):
        return None
    return {'op': 'pfp', 'pid': pid, 'img': got['img'], 'desc': desc}


def ig_post(cfg, pid, data, story=False):
    mine = [x for x in data.get('posts') or [] if x.get('by') == pid and (x.get('era') == 'now') == IG_NOW][-5:]
    recent = '\n'.join(f"- {x.get('caption') or ''} ({x.get('desc') or '사진'})" for x in mine) or '(없음)'
    kind = '스토리(24시간 뒤 사라지는 가벼운 순간)' if story else '게시물'
    today_sp = [n for k, n in special_days(cfg, 0)]
    pc0 = person_cfg(cfg, pid)
    nm = str((cfg.get('ai_real') if pid == 'main' else ((cfg.get('people') or {}).get(pid) or {}).get('real')) or C(pc0, 'ai_name') or '').strip() or '그 사람'
    text, model = ig_ask(cfg, pid, f"# 할 일\n미니홈피 사진첩에 사진 하나 올려. 요즘 네 일상에서 있을 법한 걸로.\n"
                         f"- '사진:' 줄은 남이 사진을 보고 적은 설명이야. '나', '내'라고 쓰지 말고 네가 나오면 이름({nm})으로 적어. '글:'은 평소 네 말투 그대로.\n"
                         "- 가끔은 네가 나온 사진도 돼(셀카, 거울샷, 친구가 찍어 준 사진, 손이나 발만 나온 사진). 얼마나 자주 올릴지는 네 성격대로. 셀카 같은 거 안 찍는 성격이면 거의 안 올려. 네가 나오면 '사진:'에 셀카 · 거울샷처럼 분명히 적어.\n" +
                         (f"# 오늘은 {', '.join(today_sp)}\n그날다운 걸 올릴 수도 있어(캐릭터가 그런 걸 챙기는 사람이면).\n" if today_sp else '') +
                         f"# 네가 최근 올린 것 (겹치지 않게)\n{recent}\n\n# 형식\n사진: (무엇을 찍은 사진인지 한 줄)\n제목: (사진첩 제목, 짧게)\n글: ({'짧게, 없으면 비워도 돼' if story else '사진 밑에 쓸 말 한두 줄, 없으면 비워도 돼'})"
                         + ('' if story else "\n좋아요: (네 설정상 인기·인맥 규모로 봤을 때 하루 동안 네 홈피에 들를 사람 수. 숫자만)"))
    desc, cap = ig_field(text, '사진'), ig_field(text, '글')
    if not desc:
        return None
    desc = re.sub(r'(?<![가-힣])나(?=[\s(,.)]|$)', nm, desc)        # 그래도 '나'라고 쓰면 이름으로
    desc = re.sub(r'(?<![가-힣])(?:내|나의)(?=\s)', nm + '의', desc)
    desc = re.sub(r'(?<![가-힣])(?:내가|나는|난)(?=\s)', nm + (lambda c: '이' if (ord(c) - 0xAC00) % 28 else '가')(nm[-1]) if '가' <= nm[-1] <= '힣' else nm, desc)
    post = {'id': new_id('g'), 'by': pid, 'at': stamp(), 'desc': desc, 'caption': cap, 'likes': [], 'comments': [], 'model': model}
    ttl = ig_field(text, '제목')
    if ttl and ttl not in ('없음', '(없음)'):
        post['title'] = ttl[:40]
    try:
        n = int(re.sub(r'[^0-9]', '', ig_field(text, '좋아요')) or 0)
        if pid == 'main':        # 서미르: 학교에서 얼굴로 유명한 인기남. 본인이 적게 적어도 이 정도는 들름
            n = min(max(n, random.randint(18, 26)), 30)
        elif pid == 'yuri':      # 표유리: 조용한 계정
            n = min(n, random.randint(2, 7))
        elif pid == 'wooju':     # 비우주: 아는 사람만 들르는 정도
            n = min(n, random.randint(4, 11))
        elif pid == 'beom':      # 차범: 서미르보다는 늘 아래
            n = min(n, random.randint(9, 18))
        elif pid == 'bomin':     # 류보민: 제일 인기 많음
            n = min(max(n, random.randint(34, 46)), 58)
        if IG_NOW and pid == 'main':        # 인스타 서미르: 팔로잉은 적은데 좋아요는 많이 받음 (류보민 바로 아래)
            n = random.randint(28, 46)
        elif IG_NOW and pid != 'bomin' and n > 0:      # 인스타: 그 밖엔 조금 더 적게
            n = max(1, int(min(n, 24) * 0.7))
        if n > 0 and not story:
            post['likeN'] = min(n, 5000000)
    except ValueError:
        pass
    if story:
        post['story'] = True
    if IG_NOW:
        post['era'] = 'now'
        post.pop('title', None)
    pc = person_cfg(cfg, pid)
    if pc.get('nai_on'):
        global ERA
        old_era, ERA = ERA, ('now' if IG_NOW else ERA)
        try:
            got = nai_draw(pc, desc + (f" ({nm}은(는) 이 사진을 올린 사람 본인)" if nm and nm in desc else ''))        # 설명에 이름으로 적혀 있어도 본인인 걸 알게
        finally:
            ERA = old_era
        if got and got.get('img'):
            post['img'] = got['img']
            post['nai'] = got.get('nai') or ''
    return post


def ig_react_story(cfg, pid, post):
    """내 스토리: 하트를 누르거나, 스토리 답장(카톡)만. 댓글은 없음"""
    u = C(cfg, 'user_name')
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{u}이(가) 인스타 스토리를 올렸어(24시간 뒤 사라짐). 너라면 어떻게 반응할지.\n"
                     f"- 사진: {post.get('desc') or '(첨부)'}\n- 글: {post.get('caption') or '(없음)'}\n\n"
                     f"- 실제처럼, 너랑 {u} 사이만큼. 가깝거나 신경 쓰이는 사이면 하트는 웬만하면 눌러. 별 사이 아니면 보고 넘어가.\n"
                     "- 스토리 보고 한마디 할 게 있으면(놀리거나, 묻거나, 거기 어디냐 같은) 스토리 답장으로 카톡 말풍선 1~2줄. 가까운 사이면 꽤 자주, 아니면 가끔. 하트도 답장도 네 성격대로.\n\n"
                     "# 형식\n하트: 예 또는 아니오\n카톡: (보낼 거면 말풍선마다 / 로 나눠서, 안 보내면 비워)"), images=ig_img(post))
    like = ig_field(text, '하트').startswith('예')
    dm = ig_field(text, '카톡')
    dm = [x.strip() for x in dm.split('/') if x.strip()][:3] if dm and dm not in ('비워', '없음', '(없음)') else []
    return like, dm


def ig_react(cfg, pid, post):
    cm = '\n'.join(f"- {ig_name(cfg, c.get('by'))}: {c.get('text')}" for c in post.get('comments') or []) or '(없음)'
    u = C(cfg, 'user_name')
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{u}이(가) 미니홈피 사진첩에 올린 사진이야. 너라면 어떻게 반응할지.\n"
                     f"- 사진: {post.get('desc') or '(첨부)'}\n- 글: {post.get('caption') or '(없음)'}\n- 달린 댓글:\n{cm}\n\n"
                     "- 실제처럼 해. 대부분은 그냥 보고 넘기거나 공감만 눌러. 댓글은 네 성격상 진짜 한마디 하고 싶을 때만, 열 번에 한두 번 정도.\n"
                     "- 이미 다른 사람이 비슷한 말을 했으면 댓글 달지 마.\n\n"
                     + ("- 게시물 보고 DM으로 따로 말 걸고 싶으면(직접 묻고 싶은 게 있거나, 댓글로 하기엔 사적인 말, 놀리고 싶을 때) '카톡' 칸에 DM 말풍선 1~2줄. 가까운 사이면 종종 해. 댓글 대신 DM만 보내도 돼.\n\n" if IG_NOW else
                        "- 홈피 보고 카톡으로 따로 말 걸고 싶으면(직접 묻고 싶은 게 있거나, 댓글로 하기엔 사적인 말일 때) 카톡에 쓸 말풍선 1~2줄. 거의 안 해, 진짜 그럴 때만.\n\n") +
                     "# 형식\n좋아요: 예 또는 아니오\n댓글: (달 거면 한 줄, 안 달면 비워)\n카톡: (보낼 거면 말풍선마다 / 로 나눠서, 안 보내면 비워)"), images=ig_img(post))
    like = ig_field(text, '좋아요').startswith('예')
    c = no_at(ig_field(text, '댓글'))
    if c and random.random() < 0.5:      # 그래도 많으면 반은 거름
        c = ''
    dm = ig_field(text, '카톡')
    dm = [x.strip() for x in dm.split('/') if x.strip()][:3] if dm and dm not in ('비워', '없음', '(없음)') else []
    return like, (c if c and c not in ('비워', '없음', '(없음)') else ''), dm


def ig_rels(cfg, pid):
    """그 캐릭터의 관계 칸: {상대 id: 관계}"""
    t = P(person_cfg(cfg, pid), 'rels')
    names = {ig_name(cfg, q): q for q in ['main'] + list(dict.fromkeys(list(PEOPLE_DEF) + list((cfg.get('people') or {}))))}
    names[C(cfg, 'user_name')] = 'me'
    out = {}
    for ln in str(t or '').split('\n'):
        m = re.match(r'^\s*[-·]?\s*([^:：]{1,12})\s*[:：]\s*(.+)$', ln)
        if m and m.group(1).strip() in names:
            out[names[m.group(1).strip()]] = m.group(2).strip()
    return out


def ig_rel_name(cfg, pid, name):
    """관계 칸에 그 이름(친구 앱 캐릭터 포함)이 있으면 관계"""
    for ln in str(P(person_cfg(cfg, pid), 'rels') or '').split('\n'):
        m = re.match(r'^\s*[-·]?\s*([^:：]{1,12})\s*[:：]\s*(.+)$', ln)
        if m and name and m.group(1).strip() == str(name).strip():
            return m.group(2).strip()
    return ''


def ig_knows(cfg, a, b):
    """a가 b 글에 댓글 달 만큼 아는 사이면 그 관계 (직접 본 적 없으면 빈칸)"""
    if pworld(cfg, a) != pworld(cfg, b):
        return ''
    r = ig_rels(cfg, a).get(b, '')
    return '' if re.search(r'본 적 없|접점 없|모르는 사이', r) else r


def ig_knows_me(cfg, pid):
    """그 캐릭터가 {user}를 아는 사이인지 (관계 칸 · 캐릭터 설정 기준). 서미르(main)는 늘 앎"""
    if pid == 'main':
        return True
    r = ig_rels(cfg, pid).get('me', '')
    if r:
        return not re.search(r'본 적 없|접점 없|모르는 사이|모름', r)
    pc = person_cfg(cfg, pid)
    txt = ' '.join(str(P(pc, k) or '') for k in ('character', 'rels', 'examples'))
    u = C(cfg, 'user_name')
    return bool(u) and u in txt


def no_at(t):
    """댓글 앞에 붙는 @이름 빼기"""
    return re.sub(r'^\s*@\S+\s*', '', str(t or '')).strip()


def ig_react_char(cfg, pid, post, rel):
    """아는 캐릭터 글에 댓글 (한 줄, 안 달 수도)"""
    au = ig_name(cfg, post.get('by'))
    cm = '\n'.join(f"- {ig_name(cfg, c.get('by'))}: {c.get('text')}" for c in post.get('comments') or []) or '(없음)'
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{au}이(가) 미니홈피 사진첩에 글을 올렸어. 너랑 {au}은(는) {rel}.\n"
                     f"- 제목: {post.get('title') or ''}\n- 사진: {post.get('desc') or '(첨부)'}\n- 글: {post.get('caption') or '(없음)'}\n- 달린 댓글:\n{cm}\n\n"
                     "- 아는 사이답게 편하게. 한마디 할 게 없으면 안 달아도 돼. 이미 비슷한 말이 있으면 달지 마. @이름 붙이지 마.\n"
                     "- 달린 댓글들 말투(ㅋㅋ, ~, ^^, 외계어 같은 거) 따라 하지 마. 네 말투 예시에 있는 습관만 써.\n\n"
                     "# 형식\n댓글: (달 거면 한 줄, 안 달면 비워)"), images=ig_img(post))
    c = no_at(ig_field(text, '댓글'))
    return c if c and c not in ('비워', '없음', '(없음)') else ''


IG_MOB_PLUS = {'main': 1, 'bomin': 2}       # 서미르: 댓글 많이 달리는 편


def ig_mob(cfg, post):
    """모르는 학교 사람들(모브) 댓글 몇 개"""
    au = post.get('by')
    pid = au if au != 'me' else (persona_world(cfg, post.get('acct') or '') or 'main')
    who = ig_name(cfg, au)
    wd = pworld(cfg, pid)
    ln = int(post.get('likeN') or 0)        # 인기(공감 수)에 따라 모브 댓글 수
    n = random.choice([0, 0, 1]) if ln < 10 else random.choice([0, 1, 2]) if ln < 30 else random.choice([1, 2, 3]) if ln < 80 else random.choice([2, 3, 4]) if ln < 200 else random.choice([3, 4, 5])
    n += IG_MOB_PLUS.get(pid, 0) if au != 'me' else 0        # 원래 댓글 많이 달리는 애
    if IG_NOW and au not in ('bomin', 'main', 'me') and n > 1:
        n -= 1
    if au in ('yuri', 'wooju'):          # 표유리 · 비우주: 모르는 사람 댓글은 가끔 하나
        n = 1 if random.random() < (0.15 if au == 'yuri' else 0.25) else 0
    if not n:
        return []
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n이번엔 너 말고, {who}의 미니홈피 사진첩 글에 댓글을 다는 {'같은 세계관의 주변 사람들(동료, 아는 사람, 지나가던 팔로워 등)' if wd else '학교 사람들(일촌, 과 동기·선후배·동아리 사람 등)'} {n}명을 지어서 써.\n"
                     f"- 글쓴이: {who}\n- 제목: {post.get('title') or ''}\n- 사진: {post.get('desc') or '(첨부)'}\n- 글: {post.get('caption') or '(없음)'}\n\n"
                     "- 2004년 대학생 싸이월드 댓글 느낌. 짧게 한 줄.\n"
                     "- 사람마다 말투가 확실히 달라야 해: 단답하는 사람, 깍듯한 존댓말 {'신입' if wd else '후배'}, 무뚝뚝한 남자 {'동료' if wd else '동기'}, 장난치는 사람, 맞춤법 대충 쓰는 애 등. 다 같은 텐션으로 쓰지 마.\n"
                     "- ㅋㅋ, ~, ^^, 외계어는 많아야 한 명. 나머지는 안 써.\n"
                     f"- {IG_MOB_WHO.get(pid, '') if au != 'me' else ''}\n"
                     f"- {who}의 평판, 성격에 맞는 반응으로(무서워하는 후배, 친한 척하는 동기, 얼굴 보고 들어온 사람 등). @이름 붙이지 마.\n"
                     "- 이름은 흔한 한국 이름 세 글자.\n"
                     f"- 이 이름들은 실제 있는 사람이라 쓰면 안 돼: {', '.join(sorted(ig_known(cfg)))}\n\n"
                     "# 형식\n한 줄에 한 명씩:\n이름 | 댓글"), images=ig_img(post), free=True)
    out, known = [], ig_known(cfg)
    for row in text.split('\n'):
        m = re.match(r'^\s*[-*·]?\s*([가-힣]{2,4})\s*[|｜:：]\s*(.+)$', row)
        if m and m.group(1) in known:          # 지어낸 사람한테 실제 캐릭터 이름이 붙은 건 버림 (같은 사람이 두 번 단 것처럼 보임)
            continue
        if m and len(out) < n:
            out.append((m.group(1), no_at(m.group(2))[:120]))
    return out


def ig_reply(cfg, pid, post, cmt):
    thread = '\n'.join(f"- {ig_name(cfg, c.get('by'))}: {c.get('text')}" for c in post.get('comments') or [])
    text, _ = ig_ask(cfg, pid, f"# 할 일\n{ig_name(cfg, post.get('by'))}의 미니홈피 사진첩 댓글이야. {ig_name(cfg, cmt.get('by'))}의 마지막 댓글에 답글을 달아.\n"
                     f"- 사진: {post.get('desc') or '(첨부)'}\n- 글: {post.get('caption') or '(없음)'}\n- 댓글:\n{thread}\n\n# 형식\n답글: (한 줄)", images=ig_img(post))
    return no_at(ig_field(text, '답글') or text.split('\n')[0].strip())


class Cy:
    """방명록 · 일촌평 · 기분: 공유 암호가 있으면 Supabase(친구 앱과 같이), 없으면 insta.json"""
    def __init__(self, cfg, data):
        self.cfg, self.data = cfg, data
        self.sp = str(cfg.get('ig_space') or '').strip()
        self._g = self._i = self._h = None
        if self.sp:
            try:
                rows = sb_req(self.sp, 'ig_guest_list?select=*&order=at.desc&limit=300') or []
                self._g = [{'id': r['id'], 'host': self.pid(r['host']), 'by': self.pid(r['author']), 'by_name': r.get('author_name') or '', 'text': r.get('body') or '',
                            'at': r['at'], 'answered': r.get('reply') is not None} for r in rows]
                self._i = [{'id': r['id'], 'host': self.pid(r['host']), 'by': self.pid(r['author']), 'text': r.get('body') or '', 'at': r['at']}
                           for r in sb_req(self.sp, 'ig_ilchon?select=*&limit=400') or []]
                self._h = {self.pid(r['id']): r for r in sb_req(self.sp, 'ig_homes?select=*') or []}
            except Exception as e:
                print('[홈피 공유 읽기 실패]', type(e).__name__, str(e)[:200])
                self.sp = ''
    @staticmethod
    def pid(h):
        return h[len(SB_APP) + 1:] if str(h).startswith(SB_APP + ':') else 'x:' + str(h)
    @staticmethod
    def hid(pid):
        return pid[2:] if pid.startswith('x:') else f'{SB_APP}:{pid}'
    def guest(self):
        if self._g is not None:
            return self._g
        return sorted(self.data.get('guest') or [], key=lambda g: g.get('at', ''), reverse=True)
    def ilchon(self):
        return self._i if self._i is not None else (self.data.get('ilchon') or [])
    def mood_at(self, pid):
        if self._h is not None:
            return (self._h.get(pid) or {}).get('mood_at')
        return ((self.data.get('mood') or {}).get(pid) or {}).get('at')
    def set_mood(self, pid, m, ops):
        if not self.sp:
            ops.append({'op': 'mood', 'by': pid, 'm': m}); return
        sb_req(self.sp, 'ig_homes?on_conflict=id', 'POST', {'id': self.hid(pid), 'space': self.sp, 'app': SB_APP, 'name': ig_name(self.cfg, pid), 'mood': m, 'mood_at': stamp()}, 'resolution=merge-duplicates')
    def add_guest(self, pid, text, ops, host='me'):
        g = {'id': new_id('b'), 'host': host, 'by': pid, 'text': text, 'at': stamp()}
        if self.sp:
            g['id'] = SB_APP + '_' + g['id']
            sb_req(self.sp, 'ig_guest', 'POST', {'id': g['id'], 'space': self.sp, 'host': self.hid(host), 'host_app': SB_APP, 'author': self.hid(pid), 'author_app': SB_APP,
                                                 'author_name': ig_name(self.cfg, pid), 'body': text, 'secret': False, 'at': g['at']})
        if self._g is not None:
            self._g.insert(0, dict(g, by_name=ig_name(self.cfg, pid), answered=False))
        ops.append({'op': 'guest', 'g': g, 'sb': bool(self.sp)})
    def add_ilchon(self, pid, text, ops):
        it = {'id': new_id('i'), 'host': 'me', 'by': pid, 'text': text, 'at': stamp()}
        if self.sp:
            it['id'] = SB_APP + '_' + it['id']
            sb_req(self.sp, 'ig_ilchon?on_conflict=host,author', 'POST', {'id': it['id'], 'space': self.sp, 'host': self.hid('me'), 'host_app': SB_APP, 'author': self.hid(pid),
                                                                            'author_app': SB_APP, 'author_name': ig_name(self.cfg, pid), 'nick': '', 'body': text, 'at': it['at']}, 'resolution=merge-duplicates')
        ops.append({'op': 'ilchon', 'i': it, 'sb': bool(self.sp)})
    def reply(self, g, text, ops):
        if self.sp:
            sb_req(self.sp, 'ig_guest?id=eq.' + urllib.parse.quote(g['id']), 'PATCH', {'reply': text or '', 'reply_at': stamp()})
            if text and g.get('by') == 'me':
                ops.append({'op': 'greply', 'id': g['id'], 'text': text, 'sb': True, 'by_me': g.get('by') == 'me'})
            return
        ops.append({'op': 'greply', 'id': g['id'], 'text': text, 'by_me': g.get('by') == 'me'})


MOODS = ['기쁨', '행복', '설렘', '신남', '평범', '심심', '멍', '피곤', '졸림', '귀찮음', '바쁨', '배고픔', '외로움', '우울', '슬픔', '짜증', '화남', '사랑']


def ig_mood(cfg, pid, data):
    cur = ((data.get('mood') or {}).get(pid) or {}).get('m') or '없음'
    text, _ = ig_ask(cfg, pid, f"# 할 일\n미니홈피 '오늘의 기분'을 골라. 요즘 네 상태에 맞게.\n- 지금 걸린 것: {cur}\n- 고를 수 있는 것: {', '.join(MOODS)}\n\n# 형식\n기분: (목록에서 하나)")
    m = ig_field(text, '기분') or text
    return next((x for x in MOODS if x in m), '')


def ig_guest(cfg, pid, data):
    """내 홈피 방명록에 글 남기기"""
    u = C(cfg, 'user_name')
    old = '\n'.join(f"- {ig_name(cfg, g.get('by'))}: {g.get('text')}" for g in [g for g in data.get('guest') or [] if g.get('host') == 'me'][-6:]) or '(없음)'
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{u}의 미니홈피에 들렀어. 방명록에 글을 남겨. 지나가다 생각난 말, 근황, 할 말 같은 걸로. 네 성격대로, 1~3줄.\n"
                     f"# 최근 방명록 (겹치지 않게)\n{old}\n\n# 형식\n방명록: (남길 글. 줄을 나누려면 / )"))
    v = ig_field(text, '방명록')
    return '' if v in ('', '없음', '(없음)') else '\n'.join(x.strip() for x in v.split('/') if x.strip())[:400]


IG_GUEST_MOB = {'main': 0.12, 'bomin': 0.2}      # 모르는 사람이 방명록 남기는 정도 (한 번 돌 때 확률)
IG_MOB_WHO = {'main': '서미르는 학교에서 얼굴로 유명한 인기남이야. 홈피엔 여자가 많이 와. 아는 누나, 과 후배, 예전에 썸 탔던 애, 연락 끊긴 애, 파도타기로 들어온 다른 과 애, 친구가 보여 줘서 구경 온 애 등. 은근히 관심 보이거나 말 한번 걸어 보려는 글이 섞여. 남자는 있어도 한 명.'}


def ig_mob_guest(cfg, host, old):
    """모르는 학교 사람이 캐릭터 홈피 방명록에 한 마디"""
    who = ig_name(cfg, host)
    text, _ = ig_ask(cfg, host, fix_josa(f"# 할 일\n이번엔 너 말고, {who}의 미니홈피 방명록에 글을 남기는 학교 사람(일촌, 과 사람, 아는 사람) 한 명을 지어서 써.\n"
                     f"- {who}의 평판, 성격에 맞는 사람으로. {IG_MOB_WHO.get(host, '')}\n"
                     "- 2004년 싸이월드 방명록 느낌. 1~2줄. 사람마다 말투 다르게(ㅋㅋ, ~, 외계어는 그 사람이 쓸 법할 때만).\n"
                     f"# 최근 방명록 (겹치지 않게, 말투 따라 하지 말고)\n{old}\n\n"
                     "# 형식\n이름: (싸이 닉네임. 실명 세 글자도 되고, 특수문자 섞은 2004년식 닉도 돼. 10자 안쪽)\n방명록: (줄을 나누려면 / )"), free=True)
    nm, v = ig_field(text, '이름'), ig_field(text, '방명록')
    nm = re.sub(r'\s+', '', nm or '')[:10]
    if not nm or nm in ('없음', '(없음)') or not v or v in ('없음', '(없음)') or any(k in nm for k in ig_known(cfg)):          # 실제 캐릭터 이름을 단 가짜 방명록은 버림
        return '', ''
    return nm, '\n'.join(x.strip() for x in v.split('/') if x.strip())[:300]


def ig_guest_char(cfg, pid, host, rel, old):
    """아는 캐릭터 홈피 방명록에 글 남기기"""
    hn = ig_name(cfg, host)
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{hn}의 미니홈피에 들렀어. 너랑 {hn}은(는) {rel}. 방명록에 한마디 남겨. 아는 사이답게, 네 성격대로 1~2줄.\n"
                     f"# 최근 방명록 (겹치지 않게, 말투 따라 하지 말고)\n{old}\n\n# 형식\n방명록: (남길 글. 줄을 나누려면 / , 안 남기면 비워)"))
    v = ig_field(text, '방명록')
    return '' if v in ('', '비워', '없음', '(없음)') else '\n'.join(x.strip() for x in v.split('/') if x.strip())[:300]


def ig_greply(cfg, pid, g, who=None):
    """그 캐릭터 홈피 방명록에 남은 글 → 주인 답글"""
    u = who or C(cfg, 'user_name')
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{u}이(가) 네 미니홈피 방명록에 글을 남겼어. 홈피 주인으로 답글을 달지 정해.\n- 남긴 글: {g.get('text')}\n- 네 성격이면 굳이 답 안 할 글이면 비워. 답할 거면 성격대로 짧게. 친절하게 응대하거나 고맙다고 인사치레하지 마(원래 그런 성격이면 괜찮아).\n\n# 형식\n답글: (달 거면 한두 줄, 안 달면 비워)"))
    v = ig_field(text, '답글')
    return '' if v in ('', '없음', '(없음)', '비워', '(비워)', '비움') else v[:300]


def ig_ilchon(cfg, pid):
    u = C(cfg, 'user_name')
    text, _ = ig_ask(cfg, pid, fix_josa(f"# 할 일\n{u}의 미니홈피 첫 화면에 걸릴 일촌평을 남겨. 일촌평은 그 사람을 두고 하는 한 줄 평이야. 네 성격대로, 30자 안쪽.\n\n# 형식\n일촌평: (한 줄)"))
    v = ig_field(text, '일촌평')
    return '' if v in ('', '없음', '(없음)') else v[:60]


def make_insta(cfg, act='sync'):
    global IG_NOW
    data = load(INSTA, None) or {'posts': []}
    posts = data.get('posts') or []
    ops, t, pp = [], now(), ig_people(cfg)
    pp_all = ig_people(cfg, True)        # 인스타(현재)는 미니홈피에서 숨긴 사람도 나옴
    cy = Cy(cfg, data)
    if act.startswith('post:') or act.startswith('story:'):      # 바로 올리게 (첫 게시물, 테스트)
        k, pid = act.split(':', 1)
        if pid.endswith('@now'):
            pid, IG_NOW = pid[:-4], True
        if pid in (pp_all if IG_NOW else pp):
            p = ig_post(cfg, pid, data, story=(k == 'story'))
            IG_NOW = False
            if p:
                ops.append({'op': 'post', 'post': p})
    if act.startswith('redo:'):          # 캐릭터 글 내용 다시 받기 (같은 글 자리에 새로 씀)
        x = next((y for y in posts if y.get('id') == act[5:]), None)
        if x and x.get('by') in pp_all:
            IG_NOW = x.get('era') == 'now' or bool(x.get('story'))
            p = ig_post(cfg, x['by'], {'posts': [y for y in posts if y is not x]}, story=bool(x.get('story')))
            IG_NOW = False
            if p:
                ops.append({'op': 'redo', 'id': x['id'], 'post': p}); print(f"[홈피] {x['by']} 글 다시 씀")
    if act == 'auto':
        try:
            q0, q1 = int(cfg.get('quiet_from', 1)), int(cfg.get('quiet_to', 9))
        except (TypeError, ValueError):
            q0, q1 = 1, 9
        h = t.hour
        quiet = (q0 <= h < q1) if q0 < q1 else (h >= q0 or h < q1)
        if not quiet and cfg.get('insta_auto', True):
            for pid in pp:
                last = max([x['at'] for x in posts if x.get('by') == pid and not x.get('story') and x.get('era') != 'now'] or [''])
                lasts = max([x['at'] for x in posts if x.get('by') == pid and x.get('story')] or [''])
                gp = mins(last, stamp()) / 60 if last else 99          # 몇 시간 만인지로 정함 (예약 실행이 들쭉날쭉해도)
                gs = mins(lasts, stamp()) / 60 if lasts else 99
                gap = ig_gap(cfg, pid)
                cf = cfg.get('cy_freq') or ''          # 설정: 미니홈피 글 빈도
                gap = gap / 2 if cf == 'often' else max(20, gap * 6) if cf == 'daily' else max(44, gap * 12) if cf == 'rare' else gap
                if cf != 'off' and gp > gap and random.random() < min(0.9, (gp - gap) / (gap * 2)):      # 캐릭터마다 올리는 간격이 다름
                    p = ig_post(cfg, pid, data)
                    if p:
                        ops.append({'op': 'post', 'post': p}); print(f'[인스타] {pid} 게시물')
                elif pid != 'me' and cfg.get('nai_on') and cfg.get('pfp_auto', True) and hours_since(((cfg.get('photo_at') or {}).get(pid))) > 24 * 5 and random.random() < 0.05 and not any(o.get('op') == 'pfp' for o in ops):
                    pf = ig_pfp(cfg, pid)      # 가끔 프사 바꾸기 (5일 넘었으면 한 번씩)
                    if pf:
                        ops.append(pf); print(f'[프사] {pid} {pf["desc"]}')
                else:
                    mm = cy.mood_at(pid)
                    gm = mins(mm, stamp()) / 60 if mm else 99
                    if gm > 8 and random.random() < min(1, (gm - 8) / 10):
                        m = ig_mood(cfg, pid, data)
                        if m:
                            cy.set_mood(pid, m, ops); print(f'[홈피] {pid} 기분 {m}')
                lg = max([g['at'] for g in cy.guest() if g.get('host') == 'me' and g.get('by') == pid] + [str((data.get('guest_at') or {}).get(pid) or '')])        # 내가 지운 글도 남긴 걸로 침 (안 그러면 지우자마자 또 씀)
                hg = mins(lg, stamp()) / 60 if lg else 72
                if ig_knows_me(cfg, pid) and not any(o.get('op') == 'guest' and o['g'].get('host') == 'me' for o in ops) and hg > 120 and random.random() < min(0.3, (hg - 120) / 480):        # 닷새는 지나야, 그 뒤로 조금씩
                    v = ig_guest(cfg, pid, {'guest': cy.guest()})
                    if v:
                        cy.add_guest(pid, v, ops); ops.append({'op': 'gat', 'by': pid}); print(f'[홈피] {pid} 방명록')
                if ig_knows_me(cfg, pid) and not any(i.get('host') == 'me' and i.get('by') == pid for i in cy.ilchon()) and random.random() < 0.15:      # 모르는 사이면 일촌평 · 방명록 안 남김
                    v = ig_ilchon(cfg, pid)
                    if v:
                        cy.add_ilchon(pid, v, ops); print(f'[홈피] {pid} 일촌평')
    if act == 'auto' and cfg.get('insta_auto', True) and cfg.get('ig_now') != 'off':        # 인스타(현재): 게시물 · 스토리 따로
        try:
            q0, q1 = int(cfg.get('quiet_from', 1)), int(cfg.get('quiet_to', 9))
        except (TypeError, ValueError):
            q0, q1 = 1, 9
        quiet = (q0 <= t.hour < q1) if q0 < q1 else (t.hour >= q0 or t.hour < q1)
        IG_NOW = True
        try:
            for pid in ([] if quiet else pp_all):
                last = max([x['at'] for x in posts if x.get('by') == pid and not x.get('story') and x.get('era') == 'now'] or [''])
                lasts = max([x['at'] for x in posts if x.get('by') == pid and x.get('story')] or [''])
                gp = mins(last, stamp()) / 60 if last else 99
                gs = mins(lasts, stamp()) / 60 if lasts else 99
                gap = ig_gap(cfg, pid) * 2 if cfg.get('ig_now') == 'often' else max(20, ig_gap(cfg, pid) * 6)          # 기본: 하루 한 번쯤 (API 아끼기)
                if gp > gap and random.random() < min(0.8, (gp - gap) / (gap * 2)):
                    p = ig_post(cfg, pid, data)
                    if p:
                        ops.append({'op': 'post', 'post': p}); print(f'[인스타·현재] {pid} 게시물')
                elif gs > gap * 2 and random.random() < min(0.3, (gs - gap * 2) / (gap * 4)):
                    p = ig_post(cfg, pid, data, story=True)
                    if p:
                        ops.append({'op': 'post', 'post': p}); print(f'[인스타·현재] {pid} 스토리')
        finally:
            IG_NOW = False
    if act == 'auto':                   # 캐릭터 홈피 방명록: 모르는 사람 · 아는 캐릭터가 남김 (주인 답글은 밑에서)
        gl = cy.guest()
        for host in [p for p in pp if p != 'me']:
            hl = [g for g in gl if g.get('host') == host]
            old = '\n'.join(f"- {g.get('by_name') or ig_name(cfg, g.get('by'))}: {g.get('text')}" for g in hl[:5]) or '(없음)'
            lm = max([g['at'] for g in hl if str(g.get('by')).startswith('mob:')] or [''])
            if (not lm or mins(lm, stamp()) > (4 if host == 'bomin' else 6 if host == 'main' else 10) * 60) and random.random() < IG_GUEST_MOB.get(host, 0.04):
                nm, v = ig_mob_guest(cfg, host, old)
                if nm:
                    cy.add_guest('mob:' + nm, v, ops, host=host); print(f'[홈피] 모브 {nm} → {host} 방명록')
            for q in pp:
                if q in ('me', host):
                    continue
                rel = ig_knows(cfg, q, host)
                lq = max([g['at'] for g in hl if g.get('by') == q] or [''])
                if rel and (not lq or mins(lq, stamp()) > 48 * 60) and random.random() < 0.03:
                    v = ig_guest_char(cfg, q, host, rel, old)
                    if v:
                        cy.add_guest(q, v, ops, host=host); print(f'[홈피] {q} → {host} 방명록')
    for post in posts[-30:]:
        IG_NOW = post.get('era') == 'now' or bool(post.get('story'))
        ppq = pp_all if IG_NOW else pp
        if post.get('story') and mins(post['at'], stamp()) > 24 * 60:
            continue
        if post.get('by') == 'me' and post.get('desc') and not post.get('img') and not post.get('drawn') and not post.get('noDraw') and cfg.get('nai_on'):     # 글로 설명한 사진은 그려서 붙임
            global ERA
            old_era, ERA = ERA, ('now' if post.get('era') == 'now' else ERA)
            try:
                got = nai_draw(wear_persona(cfg, post.get('acct') or '', cfg), post['desc'], mine=True)        # 올린 프로필의 외모로
            finally:
                ERA = old_era
            ops.append({'op': 'img', 'id': post['id'], 'img': (got or {}).get('img') or '', 'nai': (got or {}).get('nai') or ''})
        cfgq = wear_persona(cfg, post.get('acct') or '', cfg) if post.get('by') == 'me' else cfg        # 내 글은 올린 프로필의 사람으로 보고 반응
        pers = (cfgq.get('_persona') or '') if post.get('by') == 'me' else ''
        ids_ = {g.get('id') for g in cfg.get('rooms') or []}
        ppr = [q for q in ppq if not pworld(cfg, q) or any(rid in ids_ and persona_of(cfg, rid) == '' for rid, _, _ in one_rooms(cfg, q))]        # 세계관이 다르면, 기본 프로필로 대화하는 방이 있을 때만 앎
        if pers:        # 다른 프로필로 올린 글: 그 프로필을 아는 애만 (그 프로필로 채팅하는 방이 있거나, 프로필 설정 · 관계 칸에 이름이 나옴)
            pz = (cfg.get('personas') or {}).get(pers) or {}
            ptxt = f"{pz.get('info') or ''}\n{pz.get('rel') or ''}"
            def _nm(q):
                pcq = person_cfg(cfg, q)
                return [n for n in {str(C(pcq, 'ai_name') or '').strip(), str((cfg.get('ai_real') if q == 'main' else ((cfg.get('people') or {}).get(q) or {}).get('real')) or '').strip()} if len(n) >= 2]
            ppr = [q for q in ppq if any(persona_of(cfg, rid) == pers for rid, _, _ in one_rooms(cfg, q)) or any(n in ptxt or (len(n) >= 3 and n[1:] in ptxt) for n in _nm(q))]
            if post.get('by') == 'me' and mins(post['at'], stamp()) < 24 * 60:
                print(f"[인스타] 내 글({'스토리' if post.get('story') else '게시물'}) 프로필 {pers}: 아는 사람 {ppr or '없음'}")
        if post.get('by') == 'me' and post.get('story'):          # 내 스토리: 하트 · 스토리 답장(카톡)
            for pid in ppr:
                if pid in (post.get('handled') or []):
                    continue
                like, dm = ig_react_story(cfgq, pid, post)
                print(f"[인스타] {pid} 내 스토리 봄: 하트 {'O' if like else 'X'} · 답장 {len(dm)}줄")
                ops.append({'op': 'handled', 'id': post['id'], 'by': pid})
                if like:
                    ops.append({'op': 'like', 'id': post['id'], 'by': pid, 'story': True})
                rid, has = dm_room(cfg, pid, pers, True)
                if dm and rid and not any(o.get('op') == 'dm' and o.get('room') == rid for o in ops):      # 다른 프로필로 쓰는 방이면 안 보냄
                    at = stamp()
                    ops.append({'op': 'dm', 'room': rid, 'by': pid, 'story': True, 'mk': not has, 'persona': pers, 'items': [{'id': new_id('a'), 'from': 'ai', 'text': t1[:300], 'at': at, 'first': True, 'ig': post['id'], 'igStory': (post.get('caption') or post.get('desc') or '')[:60]} for t1 in dm]})
        if post.get('by') == 'me' and not post.get('story'):
            for pid in ppr:
                if pid in (post.get('handled') or []):
                    continue
                like, c, dm = ig_react(cfgq, pid, post)
                rid, has = dm_room(cfg, pid, pers, IG_NOW)        # 인스타 글은 지금 시대 방(DM), 미니홈피 글은 2004 방
                if dm and rid and random.random() < (0.9 if IG_NOW else 0.6) and not any(o.get('op') == 'dm' and o.get('room') == rid for o in ops):
                    at = stamp()
                    ops.append({'op': 'dm', 'room': rid, 'by': pid, 'mk': not has, 'persona': pers, 'items': [{'id': new_id('a'), 'from': 'ai', 'text': t1[:300], 'at': at, 'first': True, 'ig': post['id'], **({'igPost': (post.get('caption') or post.get('title') or post.get('desc') or '')[:60]} if IG_NOW else {})} for t1 in dm]})
                if c and (any(x.get('by') not in ('me', None) and not x.get('to') for x in post.get('comments') or []) or any(o.get('op') == 'comment' and o.get('id') == post['id'] for o in ops)):
                    c = ''      # 친구 댓글은 한 게시물에 한 명만
                ops.append({'op': 'handled', 'id': post['id'], 'by': pid})
                if like:
                    ops.append({'op': 'like', 'id': post['id'], 'by': pid})
                if c:
                    ops.append({'op': 'comment', 'id': post['id'], 'comment': {'id': new_id('c'), 'by': pid, 'text': c, 'at': stamp()}})
        if not post.get('story') and not post.get('crowd') and not post.get('ext') and mins(post['at'], stamp()) < 3 * 24 * 60 and act in ('auto', 'sync'):      # 예약 실행이 밀려도 앱에서 깨울 때 달리게
            ops.append({'op': 'crowd', 'id': post['id']})        # 모브 · 아는 캐릭터 댓글 (글마다 한 번)
            for q in ppq:
                rel = ig_knows(cfg, q, post.get('by')) if post.get('by') != 'me' else ''
                if q != post.get('by') and rel and random.random() < 0.6:
                    c = ig_react_char(cfg, q, post, rel)
                    if c:
                        ops.append({'op': 'comment', 'id': post['id'], 'comment': {'id': new_id('c'), 'by': q, 'text': c, 'at': stamp()}})
                        print(f'[홈피] {q} → {post.get("by")} 댓글')
            for nm, c in ig_mob(cfg, post):
                ops.append({'op': 'comment', 'id': post['id'], 'comment': {'id': new_id('c'), 'by': 'mob:' + nm, 'text': c, 'at': stamp(), 'answered': True}})
                print(f'[홈피] 모브 {nm} 댓글')
        cs = post.get('comments') or []
        for c in cs:
            if c.get('by') != 'me' or c.get('answered'):
                continue
            to = next((x for x in cs if x.get('id') == c.get('to')), None)
            pid = to.get('by') if to and to.get('by') != 'me' and not str(to.get('by')).startswith('mob:') else (post.get('by') if post.get('by') != 'me' else next((x.get('by') for x in reversed(cs) if x.get('by') not in ('me', None)), 'main'))
            if pid not in ppq:
                pid = 'main'
            r = ig_reply(cfg, pid, post, c)
            print(f'[홈피] 내 댓글에 {pid} 답글', '있음' if r else '없음')
            ops.append({'op': 'answered', 'id': post['id'], 'cid': c['id']})
            if r:
                ops.append({'op': 'comment', 'id': post['id'], 'comment': {'id': new_id('c'), 'by': pid, 'text': r, 'at': stamp(), 'to': c['id']}})
    IG_NOW = False
    for g in cy.guest()[:60]:          # 캐릭터 홈피 방명록에 남은 글 → 주인 답글
        if g.get('by') != g.get('host') and g.get('host') in pp and not g.get('answered') and g.get('text'):
            mob = str(g.get('by')).startswith('mob:')
            p = 1 if g.get('by') == 'me' else (0.08 if g['host'] == 'main' else 0.3) if mob else 0.35        # 남이 남긴 글엔 가끔만 (메인은 모르는 사람 글 거의 무시)
            r = ig_greply(cfg, g['host'], g, who=g.get('by_name')) if random.random() < p else ''
            cy.reply(g, r, ops)
    space = str(cfg.get('ig_space') or '').strip()
    if space:
        try:                            # 나한테 온 일촌신청 알림 (한 번만)
            done = set(data.get('fr_notified') or [])
            for f in sb_req(space, f"ig_friends?select=*&status=eq.wait&to_home=eq.{SB_APP}:me") or []:
                if f.get('id') and f['id'] not in done:
                    ops.append({'op': 'frn', 'id': f['id'], 'name': f.get('from_name') or '친구', 'msg': f.get('msg') or ''})
        except Exception as e:
            print('[일촌신청 확인 실패]', type(e).__name__)
        try:
            ext_insta(cfg, space, data, pp, ops)
            ext_share(cfg, space, data, ops)
        except Exception as e:
            print('[공유 인스타 실패]', type(e).__name__, str(e)[:200])
    return {'insta': ops} if ops else None


LATER = 'data/ig_later.json'
DRIP_OPS = ('post', 'comment', 'guest', 'greply', 'ilchon')      # 캐릭터 글 · 댓글 · 방명록: 한꺼번에 말고 띄엄띄엄


def apply_insta(ops):
    data = load(INSTA, None) or {'posts': []}
    posts = data.setdefault('posts', [])
    by = {x.get('id'): x for x in posts}
    for o in ops:
        if o.get('sb'):                 # Supabase에 이미 씀 (알림용)
            continue
        if o['op'] == 'gat':
            data.setdefault('guest_at', {})[o['by']] = stamp()
            continue
        if o['op'] == 'frn':
            data['fr_notified'] = ((data.get('fr_notified') or []) + [o['id']])[-200:]
            continue
        if o['op'] == 'pfp':            # 캐릭터가 바꾼 프사 → 설정 파일 (예전 프사는 기록으로)
            c0 = load(CONFIG, None)
            if c0 is not None:
                pid = o['pid']; key = 'ai_photo'
                old = c0.get(key) if pid == 'main' else ((c0.get('people') or {}).get(pid) or {}).get(key)
                if old:
                    hl = [x for x in (c0.setdefault('photo_hist', {}).get(pid) or []) if x not in (old, o['img'])]
                    c0['photo_hist'][pid] = ([old] + hl)[:30]
                if pid == 'main':
                    c0[key] = o['img']
                else:
                    c0.setdefault('people', {}).setdefault(pid, {})[key] = o['img']
                c0.setdefault('photo_at', {})[pid] = stamp()
                write(CONFIG, c0)
            continue
        if o['op'] == 'redo':            # 글 내용 다시 받기: 자리 · 시각은 두고 내용만 갈아 끼움
            x = by.get(o['id'])
            if x:
                p0 = o['post']
                for k in ('desc', 'caption', 'title', 'img', 'nai', 'likeN', 'model'):
                    if k in p0:
                        x[k] = p0[k]
                    else:
                        x.pop(k, None)
                for k in ('naiReq', 'drawn', 'drawing', 'noDraw', 'crowd', 'handled', 'sbImg'):
                    x.pop(k, None)
                x['likes'], x['comments'] = [], []
            continue
        if o['op'] == 'sbid':            # 서버가 친구 쪽에 올린 글 표시
            x = by.get(o['id'])
            if x and (not x.get('sbId') or o.get('force')):
                x['sbId'] = o['sbId']
                if o.get('sbImg'):
                    x['sbImg'] = o['sbImg']
            continue
        if o['op'] == 'exth':
            data['ext_handled'] = (data.get('ext_handled') or []) + [o['key']]
            data['ext_handled'] = data['ext_handled'][-400:]
            continue
        if o['op'] == 'dm':             # 인스타 보고 카톡으로
            pth = f"data/rooms/{o['room']}.json"
            st = load(pth, None) or {'chat': [], 'letters': {}, 'memory': {}}
            have = {m.get('id') for m in st.get('chat') or []}
            st.setdefault('chat', []).extend(m for m in o['items'] if m['id'] not in have)
            st['updated_at'] = stamp()
            write(pth, st)
            if o.get('mk'):          # 아직 없는 방: 앱이 보고 채팅 목록에 만들어 줌
                data['dmrooms'] = [d for d in data.get('dmrooms') or [] if d.get('id') != o['room']][-20:] + [{'id': o['room'], 'pid': o['by'], 'at': stamp(), 'persona': o.get('persona') or ''}]
            continue
        if o['op'] == 'mood':
            data.setdefault('mood', {})[o['by']] = {'m': o['m'], 'at': stamp()}
            continue
        if o['op'] == 'guest':
            gl = data.setdefault('guest', [])
            if not any(g.get('id') == o['g']['id'] for g in gl):
                gl.append(o['g'])
            data['guest'] = gl[-400:]
            continue
        if o['op'] == 'greply':
            for g in data.get('guest') or []:
                if g.get('id') == o['id']:
                    g['answered'] = True
                    if o.get('text'):
                        g['reply'] = {'text': o['text'], 'at': stamp()}
            continue
        if o['op'] == 'ilchon':
            il = [i for i in data.get('ilchon') or [] if not (i.get('host') == o['i']['host'] and i.get('by') == o['i']['by'])]
            data['ilchon'] = (il + [o['i']])[-200:]
            continue
        if o['op'] == 'post':
            if o['post']['id'] not in by:
                posts.append(o['post']); by[o['post']['id']] = o['post']
            continue
        x = by.get(o.get('id'))
        if not x:
            continue
        if o['op'] == 'img':
            x['drawn'] = True
            x.pop('naiReq', None)
            x.pop('drawing', None)
            if o.get('img'):
                x['img'] = o['img']
                if o.get('nai'):
                    x['nai'] = o['nai']
            continue
        if o['op'] == 'handled':
            x.setdefault('handled', []).append(o['by'])
        elif o['op'] == 'crowd':
            x['crowd'] = True
        elif o['op'] == 'like' and o['by'] not in x.setdefault('likes', []):
            x['likes'].append(o['by'])
            x.setdefault('likeAt', {})[o['by']] = stamp()
        elif o['op'] == 'comment':
            x.setdefault('comments', []).append(o['comment'])
        elif o['op'] == 'answered':
            for c in x.get('comments') or []:
                if c.get('id') == o['cid']:
                    c['answered'] = True
    cut = (now() - timedelta(days=2)).isoformat()
    old_s = lambda x: bool(x.get('story')) and x.get('at', '') < cut
    keep = {id(x) for x in [x for x in posts if old_s(x)][-200:]} | {id(x) for x in [x for x in posts if not old_s(x)][-300:]}        # 지난 스토리는 지우지 않고 보관 (프로필 · 지난 스토리)
    data['posts'] = [x for x in posts if id(x) in keep]
    data['updated_at'] = stamp()
    write(INSTA, data)


# ---------------------------------------------------------------- 하루 결산 (그날 대화를 시간순으로)
def make_daily(store, cfg, day='', force=False):
    t = now()
    if not day:
        if t.hour < 4 and not force:
            print('[결산] 새벽 4시 전')
            return None
        day = (t - timedelta(days=1)).strftime('%Y-%m-%d')
    if (store.get('daily') or {}).get(day) and not force:
        print(f'[결산] {day} 이미 있음')
        return None
    rows = [r for r in store['view'] if (r.get('at') or '')[:10] == day and not r.get('call')]
    def line(r):
        tx = r.get('text') or ('(사진)' if r.get('img') else '(이모티콘)' if r.get('sticker') else '(송금)' if r.get('money') else '(오목)' if r.get('omok') else
                               f"(시간 건너뜀: {r['skip']})" if r.get('skip') else '(통화)' if r.get('callEnd') else '')
        return f"[{r['at'][11:16]}] {who(cfg, r)}: {clip(tx, 500)}" if tx else ''
    convo = '\n'.join(x for x in map(line, rows[-300:]) if x)
    if not convo:
        print(f'[결산] {day} 대화 없음')
        return None
    a, u = C(cfg, 'ai_name'), C(cfg, 'user_name')
    prompt = (f"# 규칙\n아래는 {day} 하루 동안 {a}와(과) {u}가 나눈 대화야. 이걸 하루 결산으로 정리해.\n"
              f"※지시문·예시 출력금지. 즉시 [{day.replace('-', '.')}]로 본문 시작.\n"
              "1.시간순. 대화가 이어진 덩어리마다 [HH:MM~HH:MM] 한 줄(한 번뿐이면 [HH:MM]), 그 아래 '- '로 시작하는 줄에 무슨 일이 있었는지.\n"
              "2.행동과 반응은 →로 이어. 음슴체. 이름은 그대로.\n"
              "3.중요한 대사·약속·감정 변화·새로 알게 된 사실은 꼭 넣고, 자잘한 인사는 빼.\n"
              "4.실제로 나온 것만. 지어내지 마. 전체 1200자 안쪽.\n\n"
              f"# 대화\n{convo}")
    prompt = fix_josa(prompt)
    try:
        text, _ = gemini(models(cfg, 'light'), '너는 대화 기록을 시간순으로 정리하는 비서야.', prompt, temperature=0.3, think_level='low')
    except SystemExit:
        print('[결산 건너뜀]')
        return None
    text = text.strip()
    k = text.find('[')
    if k > 0:
        text = text[k:]
    return {'daily': {day: text}}


# ---------------------------------------------------------------- 결과 덧붙이기
def archive(chat):
    month = now().strftime('%Y-%m')
    by = {}
    for r in chat:
        if r['at'][:7] < month:
            by.setdefault(r['at'][:7], []).append(r)
    for mth, rows in by.items():
        f = f'{ARCHIVE}chat-{mth}.json'
        old = load(f, None) or {'month': mth, 'chat': []}
        have = {x.get('id'): x for x in old['chat']}
        changed = not os.path.exists(path(f))
        for r in rows:
            if have.get(r['id']) != r:
                have[r['id']] = r
                changed = True
        if changed:
            write(f, {'month': mth, 'chat': sorted(have.values(), key=lambda x: x.get('at', ''))})


def apply(store, patch):
    store.pop('view', None)
    if patch.get('suggest'):
        store['suggest'] = patch['suggest']
    if patch.get('daily'):
        store.setdefault('daily', {}).update(patch['daily'])
        for k in sorted(store['daily'])[:-120]:
            store['daily'].pop(k, None)
    if 'photo_seen' in patch:
        store['photo_seen'] = patch['photo_seen']
    rd = patch.get('redraw')
    if rd:
        for r in store['chat']:
            if r.get('id') == rd['id']:
                r.pop('naiReq', None)
                r.pop('drawing', None)
                if not rd.get('fail'):
                    r.update({k: rd[k] for k in ('img', 'land', 'nai') if k in rd})
    ids = {r.get('id') for r in store['chat']}
    for r in patch.get('chat') or []:
        if r['id'] not in ids:
            store['chat'].append(r)
    if patch.get('answered_upto') and patch['answered_upto'] > (store.get('answered_upto') or ''):
        store['answered_upto'] = patch['answered_upto']
    for r in store['chat']:
        if r.get('id') in (patch.get('got') or []) and r.get('money'):
            r['money']['got'] = True
    rc = patch.get('react')
    if rc:
        for r in store['chat']:
            if r.get('id') == rc.get('id'):
                r['react'], r['fav'] = rc['emoji'], True
    lt = patch.get('letter')
    if lt and (lt['date'] not in store['letters'] or patch.get('force')):
        store['letters'][lt['date']] = lt
    rp = patch.get('reply')
    if rp and rp['date'] in store['letters']:
        reps = store['letters'][rp['date']].setdefault('replies', [])
        if rp['item']['id'] not in {x.get('id') for x in reps}:
            reps.append(rp['item'])
    if patch.get('memory'):
        old = store.get('memory') or {}
        if old.get('summary'):
            log = store.setdefault('memory_log', [])
            if not any(x.get('summary') == old['summary'] for x in log):
                log.append(old)
            store['memory_log'] = log[-40:]
        mem = dict(patch['memory'])
        gone = set(mem.pop('forgot', None) or [])
        if gone:
            store['forget'] = [f for f in (store.get('forget') or []) if (f.get('id') or f.get('at')) not in gone]
            if not store['forget']:
                store.pop('forget')
        store['memory'] = mem
    archive(store['chat'])                       # 지난달까지 대화는 월별 기록으로 (지워지기 전에)
    cut = (now() - timedelta(days=KEEP_DAYS)).strftime('%Y-%m-%d')
    store['chat'] = sorted((r for r in store['chat'] if r['at'][:10] >= cut), key=lambda r: r['at'])
    store['updated_at'] = stamp()
    return store


# ---------------------------------------------------------------- 알림 (Web Push)
#   data/push.json (암호화) = {vapid: {pub, priv}, subs: [구독...]} — 앱 설정에서 알림 켤 때 생김
def push(cfg, patch):
    if (cfg.get('room_mute') or {}).get(ROOM or 'main'):
        print('[알림] 이 방은 알림 꺼짐')
        return
    box = load('data/push.json', None) or {}
    subs, priv = box.get('subs') or [], (box.get('vapid') or {}).get('priv')
    if not subs or not priv:
        return
    try:
        from pywebpush import webpush, WebPushException
    except ImportError:
        print('[알림] pywebpush 없음')
        return
    room_name = ROOM_NAME or C(cfg, 'ai_name')
    msgs = []
    if patch.get('chat') and any(r.get('call') for r in patch['chat']):
        return                              # 통화 중 대사는 알림 안 보냄
    if patch.get('chat'):
        # 말풍선마다 알림 하나씩 (카톡처럼). 첫 알림에 답장 내용을 실어서 앱이 바로 띄우게
        keep = ('id', 'from', 'who', 'text', 'at', 'img', 'land', 'caption', 'money', 'sticker', 'amb', 'call', 'ring', 'state', 'rc', 'first', 'model', 'aff', 'affn', 'affs', 'reply', 'mt', 'ark', 'sz')
        extra = {'items': [{k: r[k] for k in keep if k in r} for r in patch['chat']], 'upto': patch.get('answered_upto') or '',
                 'react': patch.get('react'), 'got': patch.get('got')}
        for i, r in enumerate([r for r in patch['chat'] if r.get('from') != 'me'][:8]):
            t = f"{code_name(cfg)} 수치 {r['ark'].get('n')}%. 비상 안정화실 이송. 전속 가이드 출석 요망" if (r.get('ark') or {}).get('k') == 'call' else '임무 투입' if r.get('ark') else '음성메시지' if VOICE_ONE.fullmatch(r.get('text') or '') else '음성통화' if r.get('ring') else '사진' if (r.get('img') or PHOTO.fullmatch(r.get('text') or '')) else ('송금' if r.get('money') else '오목' if r.get('omok') else ('이모티콘' if r.get('sticker') else (r.get('text') or '')))
            m0 = {'title': (f"{cfg.get('_world') or ''} 긴급 호출".strip() if (r.get('ark') or {}).get('k') == 'call' else who(cfg, r) if GROUP else room_name), 'body': t, 'room': ROOM or 'main', 'tag': r.get('id')}
            if GROUP:
                m0['sub'] = room_name
            if i == 0:
                m1 = dict(m0, **extra)
                m0 = m1 if len(json.dumps(m1, ensure_ascii=False).encode()) < 3300 else m0
            msgs.append(m0)
    ins_ops = patch.get('insta') or []
    if any(o.get('op') in ('comment', 'greply') for o in ins_ops):      # 나랑 상관있는 댓글만 알리려고 글 · 방명록을 봄
        try:
            idata = load(INSTA, {}) or {}
        except Exception:
            idata = {}
        iposts = {x.get('id'): x for x in idata.get('posts') or []}
        my_c = {c.get('id') for x in iposts.values() for c in x.get('comments') or [] if c.get('by') == 'me'}
        my_g = {g.get('id') for g in idata.get('guest') or [] if g.get('by') == 'me'}
    else:
        iposts, my_c, my_g = {}, set(), set()

    def for_me(o):
        if o['op'] == 'comment':
            pst = iposts.get(o.get('id')) or {}
            return pst.get('by') == 'me' or o['comment'].get('to') in my_c
        if o['op'] == 'greply':
            return o.get('id') in my_g or bool(o.get('by_me'))
        return True
    sl = [x for x in ins_ops if x.get('op') == 'like' and x.get('story')]        # 내 스토리 하트: 한 번에 묶어서
    if sl:
        msgs.append({'title': '스토리', 'body': ', '.join(ig_name(cfg, x['by']) for x in sl[:5]) + '님이 좋아합니다', 'room': 'insta', 'tag': 'sl' + sl[0]['id']})
    for o in [x for x in ins_ops if x.get('op') not in ('comment', 'greply') or for_me(x)][:6]:       # 인스타: 게시물·댓글 (캐릭터 글에 달린 남의 댓글은 안 알림)
        if o['op'] == 'post':            # 캐릭터가 올린 글은 알림 안 보냄 (나한테 온 반응만)
            continue
        elif o['op'] == 'frn':
            msgs.append({'title': o.get('name') or '친구', 'body': '일촌신청을 보냈습니다' + (': ' + clip(o['msg'], 60) if o.get('msg') else ''), 'room': 'insta', 'tag': 'fr' + o['id']})
        elif o['op'] == 'guest' and o['g'].get('host') == 'me':
            msgs.append({'title': ig_name(cfg, o['g']['by']), 'body': '방명록: ' + clip(o['g'].get('text') or '', 100), 'room': 'insta', 'tag': o['g']['id']})
        elif o['op'] == 'greply' and o.get('text'):
            msgs.append({'title': '방명록 답글', 'body': clip(o['text'], 100), 'room': 'insta', 'tag': o['id'] + 'r'})
        elif o['op'] == 'ilchon' and o['i'].get('host', 'me') == 'me':
            msgs.append({'title': ig_name(cfg, o['i']['by']), 'body': '일촌평: ' + clip(o['i'].get('text') or '', 80), 'room': 'insta', 'tag': o['i']['id']})
        elif o['op'] == 'dm':
            msgs.append({'title': ig_name(cfg, o['by']), 'body': clip(' '.join(m['text'] for m in o['items']), 120), 'room': o['room'], 'tag': o['items'][0]['id']})
        elif o['op'] == 'comment':
            msgs.append({'title': ig_name(cfg, o['comment']['by']), 'body': '댓글: ' + clip(o['comment'].get('text') or '', 100), 'room': 'insta', 'tag': o['comment']['id']})
    if patch.get('letter'):
        msgs.append({'title': C(cfg, 'ai_name'), 'body': '편지가 왔어', 'room': 'main', 'letter': True})
    if patch.get('reply'):
        msgs.append({'title': C(cfg, 'ai_name'), 'body': clip(patch['reply']['item'].get('text'), 120), 'room': 'main', 'letter': True})
    # 내가 어떤 브라우저에서 말 걸어서 온 답이면 그 브라우저로만 (다른 데서 켜져 있어도 조용히)
    if patch.get('chat') and not any(r.get('first') for r in patch['chat']):
        try:
            t0 = min(r['at'] for r in patch['chat'])
            mine = [r for r in (load_store().get('chat') or []) if r.get('from') == 'me' and r.get('at', '') <= t0]
            dev = mine[-1].get('dev') if mine else ''
        except Exception:
            dev = ''
        if dev:
            subs = [x for x in subs if x.get('dev') == dev]
            print(f'[알림] 대화 중인 기기로만 ({len(subs)})')
    subs = [{k: x[k] for k in ('endpoint', 'keys', 'expirationTime') if k in x} for x in subs]
    for n, m in enumerate(msgs):
        if m.get('body'):
            m['body'] = re.sub(r'\*+', '', m['body']).strip()      # 행동 지문 별표는 알림에서 뺌
        if n:
            time.sleep(0.6)                 # 순서대로 도착하게
        for sub in subs:
            try:
                webpush(sub, json.dumps(m, ensure_ascii=False), vapid_private_key=priv,
                        vapid_claims={'sub': 'mailto:cherrytalk@users.noreply.github.com'}, ttl=86400)
                print('[알림] 보냄')
            except WebPushException as e:
                code = getattr(getattr(e, 'response', None), 'status_code', '?')
                print(f'[알림] 실패 {code}')
            except Exception as e:
                print(f'[알림] 실패 {type(e).__name__}')


ROOM = ''


def add_usage(u):
    d = load(USAGE_FILE, None) or {}
    months = d.setdefault('months', {})
    mo = months.setdefault(u['at'][:7], {})
    for c in u.get('calls') or []:
        m = mo.setdefault(c['model'], {'in': 0, 'out': 0, 'cr': 0, 'cw': 0, 'n': 0})
        for k in ('in', 'out', 'cr', 'cw'):
            m[k] += int(c.get(k) or 0)
        m['n'] += 1
    rec = d.setdefault('recent', [])
    rec.append({'at': u['at'], 'mode': u.get('mode'), 'room': u.get('room'),
                'in': sum(c['in'] + c.get('cr', 0) + c.get('cw', 0) for c in u['calls']),
                'out': sum(c['out'] for c in u['calls']), 'model': u['calls'][-1]['model']})
    d['recent'] = rec[-60:]
    write(USAGE_FILE, d)


def refresh():
    """Actions에서 돌 때만: 저장소 최신본 받기"""
    ref = os.environ.get('GITHUB_REF_NAME')
    if not os.environ.get('GITHUB_ACTIONS') or not ref:
        return False
    import subprocess
    try:
        subprocess.run(['git', 'fetch', '-q', 'origin', ref], check=True, timeout=60)
        subprocess.run(['git', 'reset', '-q', '--hard', 'FETCH_HEAD'], check=True, timeout=60)
        return True
    except Exception as e:
        print(f'[최신본 못 받음] {e}')
        return False


# ---------------------------------------------------------------- 세계관 익명 게시판
BOARD = 'data/board.json'
BOARD_CAT = ['잡담', '질문', '썰', '불만', '목격담', '찾습니다']


def board_who(cfg):
    """같은 세계관에 사는 인물들 (게시판에 이름이 오르내릴 수 있음)"""
    w, out = str(cfg.get('_world') or ''), []
    for pid in (cfg.get('people') or {}):
        if pworld(cfg, pid) == w and not ((cfg['people'][pid]) or {}).get('removed'):
            pc = person_cfg(cfg, pid)
            out.append(f"## {code_name(pc)}\n" + clip(names(cfg, str(P(pc, 'character') or '')), 700) + (('\n' + clip(names(cfg, str(P(pc, 'rels') or '')), 500)) if P(pc, 'rels') else ''))
    return '\n\n'.join(out)


def board_news(cfg):
    """요 며칠 겉으로 드러난 일만 (임무, 이송). 둘이 나눈 얘기는 게시판이 모름"""
    a, out = code_name(cfg), []
    for r in sorted((r for ch in same_rooms(load_store(), cfg) for r in ch if r.get('ark') and not r.get('hid')), key=lambda r: r['at'])[-6:]:
        t = {'out': f'{a} 임무 투입', 'back': f'{a} 임무 중에 폭주해서 제압팀 출동' if r['ark'].get('bad') else f'{a} 임무에서 복귀', 'burst': f'{a} 폭주 직전까지 감', 'call': f'{a} 수치 80 넘어서 긴급 호출 울림', 'ward': f'{a} 비상 안정화실로 이송됨'}.get(r['ark'].get('k'))
        if t and (mins(r['at'], stamp()) or 0) < 3 * 1440:
            out.append(f"- {say_gap(mins(r['at'], stamp())).replace(' 만에', '')} 전: {t}")
    return '\n'.join(out)


def board_json(t):
    t = t[t.find('{'):t.rfind('}') + 1]
    try:
        return json.loads(t)
    except ValueError:
        print('[게시판] 형식이 안 맞아서 버림')
        return None


def make_board(cfg, act):
    """new = 새 글 몇 개 · post:글id = 그 글에 댓글"""
    w = str(cfg.get('_world') or '')
    if not w:
        print('[게시판] 세계관이 없는 캐릭터')
        return None
    u, a, t = C(cfg, 'user_name'), C(cfg, 'ai_name'), now()
    posts = ((load(BOARD, None) or {}).get('worlds') or {}).get(w) or []
    its = lore_items(cfg)
    lore = '\n\n'.join(f'[{k[0]}]\n{clip(names(cfg, b), 260)}' for k, b in random.sample(its, min(9, len(its))))
    sysp = (f"너는 '{w}' 세계관 안에 있는 직원 전용 익명 게시판을 쓰는 사람들이야. 한 명이 아니라 서로 모르는 여러 직원(센티넬, 가이드, 연구원, 행정, 식당, 신입 등 세계관에 맞게)이 각자 쓴 글처럼 써.\n\n"
            + world_note(cfg) + (f"\n\n# 세계관 사전 (이 중에서 골라 소재로)\n{lore}" if lore else '') + f"\n\n# 여기 사는 인물\n{board_who(cfg)}\n\n# {u} (이 사람도 여기 직원)\n{clip(names(cfg, str(P(cfg, 'user') or '')), 500)}")
    rule = (f"- 진짜 한국 직장 익명 게시판 말투. 짧고 건조하게, 줄임말이랑 ㅋㅋ도 자연스럽게. 글마다 말투, 길이, 텐션이 달라야 해. 설정을 설명하듯 쓰지 마.\n"
            f"- 소재는 이 세계관에서만 나올 일상: 식당, 숙소, 훈련, 매칭, 서류, 상사, 시설, 소문. 세계관에 나온 장소랑 제도를 써.\n"
            f"- {a}이랑 {u}의 사이는 비밀이야. 사람들은 겉으로 보이는 것(같이 다니더라, 분위기 이상하더라)만 알고 추측만 해. 사실을 확인해 주는 글은 쓰지 마.\n"
            f"- 코드네임이 있는 세계관이면 사람은 코드네임으로만 불러. 본명은 직원들 사이에 거의 안 알려져 있어서, 설정에 적혀 있어도 글이나 댓글에 쓰지 마.\n"
            f"- 익명이지만 직군은 게시판에 떠. role 에 쓴 사람의 직군을 짧게(센티넬, 가이드, 연구원, 행정, 의무실, 식당처럼. 세계관에 센티넬이 없으면 거기 맞는 직군). 센티넬이랑 가이드가 제일 많아. 말하는 입장이 직군이랑 맞아야 하고, 글쓴이가 다시 단 댓글은 글이랑 같은 직군.\n"
            f"- 야한 얘기, 특정인 외모 비하, 혐오 표현은 쓰지 마.\n- JSON 하나만 출력해. 다른 말은 붙이지 마.\n")
    light = models(cfg, 'light')
    if act == 'new':
        news = board_news(cfg)
        old = '\n'.join(f"- {x.get('title')}" for x in posts[-25:]) or '(없음)'
        prompt = fix_josa(f"지금은 {date_label(t.strftime('%Y-%m-%d'))} {t.strftime('%H:%M')}. 게시판에 새로 올라온 글 4개를 써 줘. 그중 {a}이(가) 언급되는 글은 1개까지.\n\n"
                          + (f"# 요즘 겉으로 드러난 일 (소문이 날 수 있음)\n{news}\n\n" if news else '') + f"# 전에 올라온 글 (겹치지 않게)\n{old}\n\n# 쓰는 법\n{rule}"
                          f"- cat 은 {', '.join(BOARD_CAT)} 중 하나. title 은 30자 안, body 는 1~5줄. 댓글은 글마다 2~6개. 글쓴이가 다시 단 댓글은 op 를 true 로. ago 는 몇 분 전에 쓴 건지(글은 5~600, 댓글은 글보다 작게). up 은 추천 수.\n"
                          '{"posts":[{"cat":"잡담","title":"","body":"","role":"센티넬","ago":40,"up":7,"comments":[{"text":"","role":"가이드","ago":31,"op":false}]}]}')
        txt, _ = gemini(light, sysp, prompt, max_tokens=6000, temperature=0.95, think_level='low')
        d = board_json(txt)
        out = []
        for x in (d or {}).get('posts') or []:
            if not isinstance(x, dict) or not str(x.get('title') or '').strip():
                continue
            ago = board_int(x.get('ago'), 5, 600, 60)
            cs = [{'id': new_id('bc'), 'at': board_at(t, min(ago - 1, board_int(c.get('ago'), 0, 600, ago // 2))), 'text': str(c.get('text')).strip()[:300], 'role': board_role(c), **({'op': True} if c.get('op') is True else {})}
                  for c in (x.get('comments') or [])[:8] if isinstance(c, dict) and str(c.get('text') or '').strip()]
            out.append({'id': new_id('bp'), 'at': board_at(t, ago), 'cat': x.get('cat') if x.get('cat') in BOARD_CAT else '잡담', 'role': board_role(x), 'title': str(x['title']).strip()[:60], 'body': str(x.get('body') or '').strip()[:900],
                        'up': board_int(x.get('up'), 0, 300, 3), 'comments': sorted(cs, key=lambda c: c['at'])})
        print(f'[게시판] 새 글 {len(out)}개')
        return {'board': {'world': w, 'posts': out}} if out else None
    pid = act.split(':', 1)[-1]
    x = next((q for q in posts if q.get('id') == pid), None)
    if not x:
        print('[게시판] 글이 없음')
        return None
    mine = x.get('me')
    talk = '\n'.join(f"- {'글쓴이' if c.get('op') else '지금 말 건 사람' if c.get('me') else '익명'}{(' (' + c['role'] + ')') if c.get('role') else ''}: {c.get('text')}" for c in x.get('comments') or []) or '(없음)'
    prompt = fix_josa(f"아래 글에 새로 달릴 댓글을 써 줘. {'3~6개' if mine and not x.get('comments') else '1~3개'}.\n\n# 글\n[{x.get('cat')}] {x.get('title')} (글쓴이: {x.get('role') or '직군 모름'})\n{x.get('body')}\n\n# 지금까지 댓글\n{talk}\n\n# 쓰는 법\n{rule}"
                      + ("- 맨 마지막에 단 사람한테 답이 가야 해.\n" if x.get('comments') else '')
                      + (f"- {a}도 이 게시판을 봐. 이 글이 {u}이(가) 쓴 것 같다고 {a}이(가) 눈치챌 만하면, 댓글 중 하나를 {a}이(가) 익명으로 달아도 돼. 이름은 안 밝히고 말투로만 티 나게.\n" if mine else '')
                      + '- text 는 한두 줄. 글쓴이가 다시 단 댓글이면 op 를 true 로' + (' (이 글의 글쓴이는 사람이라 op 는 쓰지 마)' if mine else '') + '.\n{"comments":[{"text":"","role":"가이드","op":false}]}')
    txt, _ = gemini(light, sysp, prompt, max_tokens=2000, temperature=0.95, think_level='low')
    d = board_json(txt)
    cs = [{'id': new_id('bc'), 'at': board_at(t, 0, i), 'text': str(c.get('text')).strip()[:300], 'role': board_role(c), **({'op': True} if c.get('op') is True and not mine else {})}
          for i, c in enumerate(((d or {}).get('comments') or [])[:6]) if isinstance(c, dict) and str(c.get('text') or '').strip()]
    print(f'[게시판] 댓글 {len(cs)}개')
    return {'board': {'world': w, 'to': pid, 'comments': cs}} if cs else None


def board_role(x):
    return re.sub(r'[^가-힣A-Za-z ]', '', str(x.get('role') or '')).strip()[:8]


def board_int(v, lo, hi, d):
    try:
        return max(lo, min(hi, int(v)))
    except (TypeError, ValueError):
        return d


def board_at(t, ago, sec=0):
    return (t - timedelta(minutes=max(0, ago)) + timedelta(seconds=sec)).replace(microsecond=0).isoformat()


def apply_board(b):
    data = load(BOARD, None) or {}
    ps = data.setdefault('worlds', {}).setdefault(b['world'], [])
    have = {x.get('id') for x in ps}
    ps += [x for x in b.get('posts') or [] if x['id'] not in have]
    for x in ps:
        if x.get('id') == b.get('to'):
            x.setdefault('comments', []).extend(b.get('comments') or [])
    ps.sort(key=lambda x: x.get('at') or '')
    data['worlds'][b['world']] = ps[-120:]
    data.setdefault('made', {})[b['world']] = stamp() if b.get('posts') else (data.get('made') or {}).get(b['world'], '')
    data['updated_at'] = stamp()
    write(BOARD, data)


def main():
    global TZ, ERA, ROOM
    ap = argparse.ArgumentParser()
    ap.add_argument('mode', choices=['chat', 'letter', 'reply', 'memory', 'apply', 'push', 'first', 'suggest', 'daily', 'insta', 'draw', 'stickers', 'drip', 'board'])
    ap.add_argument('patch', nargs='?')
    ap.add_argument('--date', default='')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--out')
    ap.add_argument('--room', default='main')
    a = ap.parse_args()
    cfg = load(CONFIG, None) or {}
    if cfg.get('user_real'):
        cfg['user_name'] = cfg['user_real']          # 캐릭터들이 부르는 실제 이름 (화면 이름과 따로)
    ERA = '2004'
    if a.mode == 'first':                # 선톡: 방은 여기서 고름
        try:
            TZ = ZoneInfo(C(cfg, 'timezone'))
        except Exception:
            pass
        a.room = first_room(cfg)
        if not a.room:
            return
        if os.environ.get('GITHUB_ENV'):
            with open(os.environ['GITHUB_ENV'], 'a', encoding='utf-8') as f:
                f.write(f'FIRST_ROOM={a.room}\n')
        print(f'[선톡] {a.room}')
    ROOM = a.room
    cfg = setup_room(cfg, a.room)
    try:
        TZ = ZoneInfo(C(cfg, 'timezone'))
    except Exception:
        pass
    if a.mode == 'drip':            # 나중으로 미룬 홈피 댓글 하나 꺼내기: 때가 됐으면 patch로, 아니면 기다릴 초를 찍음
        lt = load(LATER, None) or {'items': []}
        its = sorted(lt.get('items') or [], key=lambda x: x.get('due') or '')
        if not its:
            print('WAIT=-1')
            return
        x = its[0]
        try:
            w = int((datetime.fromisoformat(x['due']) - datetime.now(timezone.utc)).total_seconds())
        except Exception:
            w = 0
        if w > 0:
            print(f'WAIT={w}')
            return
        o = x['op']
        for k in ('post', 'comment', 'g', 'i'):
            if isinstance(o.get(k), dict) and o[k].get('at'):
                o[k]['at'] = stamp()
        write_plain(a.out, {'insta': [o], 'later_done': [x.get('key')]})
        print('WAIT=0')
        return
    if a.mode == 'push':
        try:
            with open(a.patch, encoding='utf-8') as f:
                push(cfg, json.load(f))
        except (OSError, TypeError, ValueError):
            pass
        return
    if a.mode == 'apply':
        try:
            with open(a.patch, encoding='utf-8') as f:
                patch = json.load(f)
        except (OSError, TypeError):
            print('덧붙일 결과가 없어요.')
            return
        if patch.get('insta'):
            apply_insta(patch['insta'])
        if patch.get('later') or patch.get('later_done'):
            lt = load(LATER, None) or {'items': []}
            done = set(patch.get('later_done') or [])
            lt['items'] = [x for x in lt.get('items') or [] if x.get('key') not in done] + [dict(x, key=x.get('key') or ('l' + str(random.getrandbits(40)))) for x in patch.get('later') or []]
            write(LATER, lt)
        if patch.get('board'):
            apply_board(patch['board'])
        if patch.get('stickers'):
            sd = load('data/stickers.json', None) or {'items': []}
            nm = {x['id']: x for x in patch['stickers']}
            for x in sd.get('items') or []:
                if x['id'] in nm and not x.get('name'):
                    x.update(name=nm[x['id']]['name'], use=nm[x['id']]['use'], auto=True)
            write('data/stickers.json', sd)
        host = mem_host(cfg)
        if host and patch.get('memory'):    # 현실방에서 정리한 기억 → 같이 쓰는 문자방 기억으로
            hs = load(host, None)
            if hs is not None:
                old = hs.get('memory') or {}
                if old.get('summary'):
                    lg = hs.setdefault('memory_log', [])
                    if not any(x.get('summary') == old['summary'] for x in lg):
                        lg.append(old)
                    hs['memory_log'] = lg[-40:]
                hs['memory'] = dict(old, summary=patch['memory'].get('summary', ''), at=patch['memory'].get('at') or stamp())
                write(host, hs)
        if any(k not in ('usage', 'status', 'insta', 'stickers', 'later', 'later_done', 'board') for k in patch):
            write(STORE, apply(load_store(), patch))
        if patch.get('status'):            # 캐릭터가 바꾼 상메 → 설정 파일
            c0 = load(CONFIG, None)
            if c0 is not None:
                for pid, v in patch['status'].items():
                    c0.setdefault('status_at', {})[pid] = stamp()
                    if pid == 'main':
                        c0['status'] = v
                    else:
                        c0.setdefault('people', {}).setdefault(pid, {})['status'] = v
                write(CONFIG, c0)
        if patch.get('usage'):
            add_usage(patch['usage'])
        print('저장했어요.')
        return
    if not cfg:
        sys.exit(f'{CONFIG} 를 읽지 못했어요. 사이트 설정에서 먼저 저장해 주세요.')
    store = load_store()
    host = mem_host(cfg)
    if host:                            # 현실방: 문자방과 같은 기억
        hm = (load(host, None) or {}).get('memory') or {}
        store['memory'] = dict(store.get('memory') or {}, summary=hm.get('summary') or (store.get('memory') or {}).get('summary') or '')
    if a.mode in ('letter', 'reply') and STORE != 'data/chat.json':
        sys.exit('편지는 메인 방에서만 써요.')
    if a.mode == 'chat':
        patch = make_chat(store, cfg)
        for _ in range(2):              # 쓰는 동안 메시지가 더 왔으면 다 읽고 다시 씀
            if not patch or any(r.get('call') for r in patch.get('chat') or []) or not refresh():
                break
            s2 = load_store()
            up = patch.get('answered_upto') or ''
            if not any(r['from'] == 'me' and r['at'] > up for r in s2['view']):
                break
            print('[새 메시지] 마저 읽고 다시 씀')
            store = s2
            patch = make_chat(store, cfg) or patch
    elif a.mode == 'first':
        patch = make_first(store, cfg)
    elif a.mode == 'suggest':
        patch = make_suggest(store, cfg)
    elif a.mode == 'letter':
        patch = make_letter(store, cfg, a.date or letter_day(), a.force)
    elif a.mode == 'reply':
        patch = make_reply(store, cfg, a.date or letter_day())
    elif a.mode == 'insta':
        patch = make_insta(cfg, a.date or 'sync')
    elif a.mode == 'daily':
        patch = make_daily(store, cfg, a.date, a.force)
    elif a.mode == 'draw':
        patch = make_redraw(store, cfg, a.date)
    elif a.mode == 'stickers':
        patch = make_stickers()
    elif a.mode == 'board':
        patch = make_board(cfg, a.date or 'new')
    else:
        mem = make_memory(store, cfg, force=True)
        patch = {'memory': mem} if mem else None
    if USAGE:
        patch = patch or {}
        md = a.mode
        if FACE and md in ('chat', 'suggest'):
            md = 'face' if md == 'chat' else 'face_suggest'      # 현실방은 따로 보이게
        patch['usage'] = {'mode': md, 'room': a.room, 'at': stamp(), 'calls': USAGE}
        items = [r for r in (patch.get('chat') or []) if r.get('from') == 'ai']
        if items:                       # 답마다 영수증: 마지막 말풍선에 붙임
            last = USAGE[-1]
            items[-1]['rc'] = {'model': last['model'], 'in': sum(c['in'] for c in USAGE), 'out': sum(c['out'] for c in USAGE),
                               'cr': sum(c.get('cr', 0) for c in USAGE), 'cw': sum(c.get('cw', 0) for c in USAGE),
                               'n': len(USAGE), 'chars': sum(len(r.get('text') or '') for r in items)}
    if patch and a.out:
        write_plain(a.out, patch)
        print('만들었어요.')


if __name__ == '__main__':
    main()
