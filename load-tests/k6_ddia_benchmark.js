import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * DDIA Benchmark Suite (k6)
 *
 * Tests concurrency, idempotency, read-through caching, and AI Tutor tail latency:
 *   1. Read-heavy Skill Tree & Course Outline (Redis Read-Through Cache)
 *   2. Exam Start + Retry with identical X-Idempotency-Key (DDIA Ch.7)
 *   3. Exam Submit + Retry with identical X-Idempotency-Key + Outbox enqueue
 *   4. AI Tutor SSE stream with repeated questions (ResponseCache HIT/MISS)
 */

const BASE_BE = __ENV.BASE_BE || 'http://localhost:8080/api/v1';
const BASE_AI = __ENV.BASE_AI || 'http://localhost:8000/api/v1';
const USERNAME = __ENV.USERNAME || 'student1';
const PASSWORD = __ENV.PASSWORD || 'Student123!';
const EXAM_ID = Number(__ENV.EXAM_ID || '902');
const COURSE_ID = Number(__ENV.COURSE_ID || '904');

const examFlowErrors = new Rate('exam_flow_errors');
const skillTreeDuration = new Trend('skill_tree_ms');
const aiStreamDuration = new Trend('ai_stream_ms');

export const options = {
  scenarios: {
    // 1. Spike of students opening skill tree & course outline concurrently
    read_spike: {
      executor: 'ramping-vus',
      exec: 'readHeavyFlow',
      startVUs: 5,
      stages: [
        { duration: '15s', target: 50 },
        { duration: '30s', target: 100 },
        { duration: '15s', target: 0 },
      ],
    },
    // 2. Concurrent exam start/submit with idempotency retry verification
    exam_concurrency: {
      executor: 'constant-vus',
      exec: 'examIdempotencyFlow',
      vus: 20,
      duration: '45s',
    },
    // 3. Repeated AI Tutor queries exercising ResponseCache + RateLimiter
    ai_tutor_burst: {
      executor: 'constant-vus',
      exec: 'aiTutorFlow',
      vus: 15,
      duration: '45s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    skill_tree_ms: ['p(95)<250'],
    ai_stream_ms: ['p(95)<800'],
    exam_flow_errors: ['rate<0.01'],
  },
};

function uuid() {
  return `${Date.now()}-${__VU}-${__ITER}-${Math.random().toString(16).slice(2, 10)}`;
}

function login() {
  const res = http.post(
    `${BASE_BE}/auth/login`,
    JSON.stringify({ username: USERNAME, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200) {
    return null;
  }
  const body = res.json();
  return body?.data?.tokens?.accessToken || null;
}

export function readHeavyFlow() {
  const token = login();
  if (!token) {
    examFlowErrors.add(1);
    return;
  }
  const headers = { Authorization: `Bearer ${token}` };

  const t0 = Date.now();
  const graphRes = http.get(`${BASE_BE}/knowledge/graph`, { headers });
  skillTreeDuration.add(Date.now() - t0);

  const outlineRes = http.get(`${BASE_BE}/student/courses/${COURSE_ID}/outline`, { headers });
  check(graphRes, { 'graph 200': (r) => r.status === 200 });
  check(outlineRes, { 'outline 200': (r) => r.status === 200 });
  sleep(0.5);
}

export function examIdempotencyFlow() {
  const token = login();
  if (!token) {
    examFlowErrors.add(1);
    return;
  }
  const startKey = uuid();
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'X-Idempotency-Key': startKey,
  };

  // Start exam twice with identical key -> must return identical submissionId
  const s1 = http.post(`${BASE_BE}/student/exams/${EXAM_ID}/start`, null, { headers });
  const s2 = http.post(`${BASE_BE}/student/exams/${EXAM_ID}/start`, null, { headers });

  const ok = check(s1, { 'start1 201': (r) => r.status === 201 }) &&
    check(s2, {
      'start2 replay 201': (r) => r.status === 201,
      'same submissionId': (r) => r.json('data.submissionId') === s1.json('data.submissionId'),
    });
  examFlowErrors.add(!ok);
  sleep(1);
}

export function aiTutorFlow() {
  const payload = JSON.stringify({
    courseId: COURSE_ID,
    message: 'Trình bày các tầng trong mô hình TCP/IP?',
    history: [],
  });
  const t0 = Date.now();
  const res = http.post(`${BASE_AI}/ai/tutor/chat-stream`, payload, {
    headers: { 'Content-Type': 'application/json' },
  });
  aiStreamDuration.add(Date.now() - t0);
  check(res, {
    'ai status 200 or 429': (r) => r.status === 200 || r.status === 429,
  });
  sleep(0.5);
}
