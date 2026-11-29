// First-run pipeline, used only when Supabase has no config/pipeline yet.
// If you import the claude.ai export (자료 → 가져오기), the imported pipeline replaces this.
export default {
  config: [{ id: 'pipeline', note: '매일 리서치 작업이 읽는 대기열. status: todo → done. 갱신은 lastChecked가 오래된 것부터.', items: [
    { ip_id: 'ip-lngshot', name: 'LNGSHOT (롱샷)', kind: 'pipeline', ask: 'USD 300,000', scope: '월드투어 10개국, 2027.4~10월', status: 'todo', lastChecked: null },
    { ip_id: 'ip-qwer', name: 'QWER', kind: 'pipeline', ask: null, scope: '월드투어, 2027 3Q', status: 'todo', lastChecked: null },
    { ip_id: 'ip-lee-junho', name: '이준호 (Lee Junho)', kind: 'pipeline', ask: 'USD 400,000', scope: '배우 팬투어, 아시아 5개 도시', status: 'todo', lastChecked: null },
    { ip_id: 'ip-byeon-wooseok', name: '변우석 (Byeon Woo-seok)', kind: 'pipeline', ask: 'USD 1,700,000', scope: '배우 팬투어, 아시아투어', status: 'todo', lastChecked: null },
    { ip_id: 'ip-yoo-yeonseok', name: '유연석 (Yoo Yeon-seok)', kind: 'pipeline', ask: '회차당 USD 80,000', scope: '아시아투어, 2027 1Q', status: 'todo', lastChecked: null },
    { ip_id: 'ip-lee-dongwook', name: '이동욱 (Lee Dong-wook)', kind: 'pipeline', ask: '회차당 USD 80,000', scope: '아시아투어, 2027 1Q', status: 'todo', lastChecked: null },
    { ip_id: 'ip-ateez', name: 'ATEEZ', kind: 'pipeline', ask: null, scope: '월드투어, 2027~', status: 'todo', lastChecked: null },
    { ip_id: 'ip-lykn', name: 'LYKN', kind: 'added', ask: null, scope: '남미', status: 'todo', lastChecked: null },
    { ip_id: 'ip-taeyang', name: 'TAEYANG (태양)', kind: 'added', ask: null, scope: '아시아', status: 'todo', lastChecked: null },
  ] }],
};
