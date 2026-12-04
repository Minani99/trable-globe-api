import { expect, test } from "./fixtures";

test("당일 여행은 복사 화면에서 바로 장소를 골라 로그인 후에도 선택을 유지한다", async ({ page }) => {
  const username = `day_${Date.now().toString(36)}`;
  const date = "2025-05-10";
  const country = { iso2Code: "KR", iso3Code: "KOR", nameEn: "South Korea", nameKo: "대한민국", latitude: 36, longitude: 128 };
  await page.request.post("/api/auth/register", { data: {
    username, displayName: "당일 여행자", email: `${username}@example.com`, password: "shared-plan-password-42",
  } });
  const source = await page.request.post("/api/private/travels", { data: {
    title: "강릉 당일 여행", startDate: date, endDate: date, visibility: "PUBLIC", photos: [],
    places: ["강릉역", "경포해변"].map((placeName, index) => ({
      country, city: null, placeName, latitude: 37.8, longitude: 128.9, visitedAt: date,
      startTime: index === 0 ? "09:30" : null, durationMinutes: 40,
    })),
  } });
  expect(source.status()).toBe(201);
  const { id } = (await source.json()).data;
  await page.request.post("/api/auth/logout");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`/${username}/travel/${id}`);
  await page.getByRole("button", { name: /내 계획으로 복사/ }).click();
  await expect(page.getByRole("checkbox", { name: "강릉역" })).toHaveAccessibleDescription("09:30 방문 · 40분 체류");
  await expect(page.getByRole("checkbox", { name: "경포해변" })).toHaveAccessibleDescription("40분 체류");
  await page.getByLabel("강릉역", { exact: true }).uncheck();
  await expect(page.getByText("2곳 중 1곳 선택")).toBeVisible();
  const link = await page.getByRole("link", { name: "로그인하고 계속" }).getAttribute("href");
  const returnPath = new URL(link!, page.url()).searchParams.get("next");
  await page.goto(returnPath!);
  await expect(page.getByLabel("강릉역", { exact: true })).not.toBeChecked();
  await expect(page.getByLabel("경포해변", { exact: true })).toBeChecked();
  const expiredReturn = new URL(returnPath!, page.url());
  expiredReturn.searchParams.set("copyDate", date);
  await page.goto(expiredReturn.href);
  const departure = page.getByLabel("새 출발일");
  await expect(departure).toHaveValue(date);
  await expect(departure).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "오늘로 설정" }).click();
  await expect(departure).toHaveValue((await departure.getAttribute("min"))!);
  await expect(page.getByLabel("강릉역", { exact: true })).not.toBeChecked();
  await expect(page.getByRole("link", { name: "로그인하고 계속" })).toBeVisible();
});

test("다른 여행자의 공개 일정을 새 날짜의 내 계획으로 가져온다", async ({ page }) => {
  const suffix = Date.now().toString(36);
  const owner = `source_${suffix}`;
  const traveler = `fork_${suffix}`;
  const pastDate = "2025-05-10";
  const country = { iso2Code: "JP", iso3Code: "JPN", nameEn: "Japan", nameKo: "일본", latitude: 36.204824, longitude: 138.252924 };

  await page.request.post("/api/auth/register", { data: {
    username: owner,
    displayName: "일정 공유자",
    email: `${owner}@example.com`,
    password: "shared-plan-password-42",
  } });
  const sourceResponse = await page.request.post("/api/private/travels", { data: {
    title: "도쿄 주말 산책",
    description: "처음 가는 사람을 위한 동선",
    startDate: pastDate,
    endDate: "2025-05-11",
    coverImageUrl: null,
    visibility: "PUBLIC",
    places: [{
      country,
      city: { nameEn: "Tokyo", nameKo: "도쿄", latitude: 35.6762, longitude: 139.6503 },
      placeName: "도쿄역",
      latitude: 35.681236,
      longitude: 139.767125,
      visitedAt: pastDate,
      memo: "오전 산책",
    }, {
      country, city: null, placeName: "나중에 갈 서점", latitude: 35.68, longitude: 139.77,
      visitedAt: null, memo: "날짜 미정",
    }],
    photos: [],
  } });
  expect(sourceResponse.status()).toBe(201);
  const sourceBody = await sourceResponse.json();
  const sourceId = sourceBody.data.id as number;
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`/studio/travels/${sourceId}/edit?plan=1`);
  await page.getByRole("tab", { name: "일정", exact: true }).click();
  const savebar = page.locator(".editor-savebar");
  const audience = page.getByRole("group", { name: "여행 기록 공개 범위" });
  await savebar.getByRole("button", { name: "공개 범위 · 전체 공개" }).click();
  await audience.getByRole("button", { name: /^비공개/ }).click();
  await savebar.getByRole("button", { name: "저장", exact: true }).click();
  await expect.poll(async () => (await page.request.get(`/api/travels/${sourceId}`)).status()).toBe(404);
  await page.reload();
  await page.getByRole("tab", { name: "일정", exact: true }).click();
  await savebar.getByRole("button", { name: "공개 범위 · 비공개" }).click();
  await expect(audience.getByRole("button", { name: /^비공개/ })).toHaveAttribute("aria-pressed", "true");
  await audience.getByRole("button", { name: /^전체 공개/ }).click();
  await savebar.getByRole("button", { name: "저장", exact: true }).click();
  await expect.poll(async () => (await page.request.get(`/api/travels/${sourceId}`)).status()).toBe(200);
  const sharing = page.locator(".plan-share-panel");
  let invalidLookup = true;
  let invalidCreate = true;
  await page.route(`**/api/private/travels/${sourceId}/share`, route => {
    if (route.request().method() === "GET" && invalidLookup) return route.fulfill({ json: { success: true, data: {} } });
    if (route.request().method() === "POST" && invalidCreate) return route.fulfill({ json: { success: true, data: null } });
    return route.continue();
  });
  await sharing.locator("summary").click();
  await expect(sharing.getByRole("status")).toContainText("공유 설정을 불러오지 못했어요");
  invalidLookup = false;
  await sharing.getByRole("button", { name: "다시 불러오기" }).click();
  await sharing.getByRole("button", { name: "일정 공유 링크 만들기" }).click();
  await expect(sharing.getByRole("status")).toContainText("공유 링크를 확인하지 못했어요");
  await expect(sharing.getByRole("textbox", { name: "공유 링크" })).toHaveCount(0);
  invalidCreate = false;
  await sharing.getByRole("button", { name: "일정 공유 링크 만들기" }).click();
  const shareUrl = await sharing.getByRole("textbox", { name: "공유 링크" }).inputValue();
  expect(shareUrl).toContain("/share/");
  await page.evaluate(() => {
    const state: { calls: ShareData[]; copied: string[]; finish: (cancel: boolean) => void } = { calls: [], copied: [], finish: () => {} };
    Object.assign(window, { shareTest: state });
    Object.defineProperty(navigator, "share", { configurable: true, value: (data: ShareData) => {
      state.calls.push(data);
      return new Promise<void>((resolve, reject) => { state.finish = cancel => cancel ? reject(new DOMException("Cancelled", "AbortError")) : resolve(); });
    } });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => { state.copied.push(value); } } });
  });
  const send = sharing.getByRole("button", { name: "일정 보내기", exact: true });
  await send.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect(send).toBeDisabled();
  await expect(sharing.getByRole("button", { name: "공유 끄기" })).toBeDisabled();
  const shared = await page.evaluate(() => (window as unknown as { shareTest: { calls: ShareData[] } }).shareTest.calls);
  expect(shared).toHaveLength(1);
  expect(shared[0].url).toBe(shareUrl);
  await page.evaluate(() => (window as unknown as { shareTest: { finish: (cancel: boolean) => void } }).shareTest.finish(true));
  await expect(send).toBeEnabled();
  await expect(sharing.getByRole("status")).toBeEmpty();
  expect(await page.evaluate(() => (window as unknown as { shareTest: { copied: string[] } }).shareTest.copied)).toEqual([]);
  await send.click();
  await page.evaluate(() => (window as unknown as { shareTest: { finish: (cancel: boolean) => void } }).shareTest.finish(false));
  await expect(sharing.getByRole("status")).toHaveText("일정을 공유했습니다.");
  await page.evaluate(() => Object.defineProperty(navigator, "share", { configurable: true, value: undefined }));
  await send.click();
  await expect(sharing.getByRole("status")).toHaveText("공유 링크를 복사했습니다.");
  expect(await page.evaluate(() => (window as unknown as { shareTest: { copied: string[] } }).shareTest.copied)).toEqual([shareUrl]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.request.post("/api/auth/logout");

  const registerResponse = await page.request.post("/api/auth/register", { data: {
    username: traveler,
    displayName: "일정 수집가",
    email: `${traveler}@example.com`,
    password: "shared-plan-password-42",
  } });
  expect(registerResponse.status()).toBe(200);

  await page.goto(`/${owner}/travel/${sourceId}`);
  await page.getByRole("button", { name: /내 계획으로 복사/ }).click();
  await expect(page.getByText("내 여행에 일정 복사")).toBeVisible();
  const departure = page.getByLabel("새 출발일");
  const today = await departure.getAttribute("min");
  for (const invalidDate of ["2000-01-01", ""]) {
    await departure.fill(invalidDate);
    await page.getByRole("button", { name: "오늘로 설정" }).click();
    await expect(departure).toHaveValue(today!);
    await expect(departure).toBeFocused();
    await expect(departure).toHaveAttribute("aria-invalid", "false");
  }
  const newStartDate = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  const rainyDate = new Date(`${newStartDate}T00:00:00Z`);
  rainyDate.setUTCDate(rainyDate.getUTCDate() + 1);
  await page.route("**/api/weather/forecast?**", route => route.fulfill({ json: { success: true, data: {
    available: true, availableFrom: null,
    days: [{ date: rainyDate.toISOString().slice(0, 10), weatherCode: 61, temperatureMax: 20, temperatureMin: 15, precipitationProbability: 80, precipitationSum: 10, source: "forecast" }],
  } } }));
  await page.getByLabel("새 출발일").fill(newStartDate);
  await expect(page.locator(".shared-itinerary-save__period")).toContainText(newStartDate);
  await page.getByText("내 날짜로 방문 순서 보기").click();
  const preview = page.locator(".shared-itinerary-save__preview");
  await expect(preview.locator("div").filter({ hasText: "도쿄역" }).locator("time")).toHaveAttribute("datetime", newStartDate);
  await expect(preview.locator("div").filter({ hasText: "나중에 갈 서점" })).toContainText("날짜 미정");
  let requests = 0;
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/private/travels", async route => {
    if (route.request().method() !== "POST") return route.continue();
    requests += 1;
    if (requests === 1) return route.fulfill({ status: 503, json: { success: false, message: "잠시 후 다시 시도해 주세요.", data: null } });
    await gate;
    await route.continue();
  });
  const copy = page.getByRole("button", { name: "2일 일정 복사" });
  await copy.click();
  await expect(page.locator(".shared-itinerary-save__panel").getByRole("alert")).toContainText("잠시 후 다시 시도해 주세요.");
  await expect(page.getByLabel("새 출발일")).toHaveValue(newStartDate);
  await expect(copy).toBeEnabled();
  try {
    await copy.click();
    await expect.poll(() => requests).toBe(2);
    await expect(page.getByLabel("새 출발일")).toBeDisabled();
    await expect(page.getByRole("button", { name: "복사 옵션 접기" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "계획에 담는 중…" })).toBeDisabled();
  } finally { release(); }

  await expect(page).toHaveURL(/\/studio\/travels\/\d+\/edit\?plan=1&source=/, { timeout: 30_000 });
  const copiedId = new URL(page.url()).pathname.split("/")[3];
  const copied = (await (await page.request.get(`/api/private/travels/${copiedId}`)).json()).data;
  expect(copied.places).toEqual(expect.arrayContaining([
    expect.objectContaining({ placeName: "도쿄역", visitedAt: newStartDate }),
    expect.objectContaining({ placeName: "나중에 갈 서점", visitedAt: null }),
  ]));
  expect(requests).toBe(2);
  await expect(page.getByRole("heading", { name: "도쿄 주말 산책" })).toBeVisible();
  await expect(page.getByRole("button", { name: "이 변경안 적용", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /DAY 1/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: /도쿄역.*편집/ }).click();
  await expect(page.getByRole("textbox", { name: "장소 이름" }).first()).toHaveValue("도쿄역");
  await expect(page.getByRole("textbox", { name: "메모" }).first()).toHaveValue("오전 산책");
});
