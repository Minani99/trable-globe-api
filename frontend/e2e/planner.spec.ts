import { expect, test } from "./fixtures";
import { readFile } from "node:fs/promises";

test("몇 번의 선택으로 여행 계획을 만들고 일차별 일정으로 이어간다", async ({ page }) => {
  const suffix = Date.now().toString(36);
  const username = `planner_${suffix}`;
  const koreaToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  await page.goto("/studio/plans/new?country=jp");
  await expect(page).toHaveURL(/\/login\?next=/);
  const loginUrl = new URL(page.url());
  expect(loginUrl.pathname).toBe("/login");
  const returnPath = loginUrl.searchParams.get("next");
  expect(returnPath).toBe("/studio/plans/new?country=JP");
  const registerResponse = await page.request.post("/api/auth/register", {
    data: {
      username,
      displayName: "계획하는 여행자",
      email: `${username}@example.com`,
      password: "planner-password-42",
    },
  });
  expect(registerResponse.status()).toBe(200);
  await page.goto(returnPath!);
  await expect(page.locator(".pb-selected-country")).toContainText("일본");

  await page.route("**/api/locations/search?**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: [{
          id: "tokyo-station",
          label: "일본 도쿄도 지요다구 마루노우치 1초메",
          name: "도쿄역",
          city: "도쿄",
          latitude: 35.681236,
          longitude: 139.767125,
        }],
        message: null,
      }),
    });
  });
  await page.route("**/api/maps/config", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { provider: "fallback", maptilerApiKey: null }, message: null }),
    });
  });
  await page.route("**/api/places/recommend?**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: [{
          id: "osm-node-1",
          name: "마루노우치 식당",
          nameLocale: "ko",
          localName: "丸の内食堂",
          city: "도쿄",
          label: "음식점 · 마루노우치",
          description: "일식 메뉴를 주로 제공하는 음식점입니다.",
          latitude: 35.682,
          longitude: 139.768,
          distanceKm: 0.8,
          categoryLabel: "음식점",
          recommendationReason: "현재 일정에서 800m · 맛집 취향과 잘 맞음 · 영업시간 정보 있음",
          openingHours: "Mo-Su 11:00-22:00",
          cuisine: "일식",
          stars: null,
          features: ["예약 가능"],
        }],
        message: null,
      }),
    });
  });
  await page.route("**/api/weather/forecast?**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: {
          available: true,
          availableFrom: null,
          days: [
            { date: koreaToday, weatherCode: 61, precipitationProbability: 80, temperatureMax: 24, temperatureMin: 19, source: "forecast" },
            { date: addDays(koreaToday, 1), weatherCode: 1, precipitationProbability: 10, temperatureMax: 26, temperatureMin: 18, source: "forecast" },
            { date: addDays(koreaToday, 2), weatherCode: 2, precipitationProbability: 20, temperatureMax: 25, temperatureMin: 18, source: "forecast" },
          ],
        },
        message: null,
      }),
    });
  });

  await page.goto("/studio/plans/new");
  await page.getByRole("button", { name: "해외여행", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const googleImportResponse = await page.request.post("/api/locations/import-google-map", {
    data: { url: "https://www.google.com/maps/place/Tokyo+Station/@35.681236,139.767125,17z" },
  });
  expect(googleImportResponse.status()).toBe(200);
  expect(await googleImportResponse.json()).toMatchObject({
    success: true,
    data: { name: "Tokyo Station", latitude: 35.681236, longitude: 139.767125 },
  });
  await expect(page.getByRole("heading", { name: "새 여행 계획" })).toBeVisible();
  const planStepNavigation = page.getByRole("navigation", { name: "여행 계획 단계 이동" });
  await expect(page.getByRole("progressbar", { name: "여행 계획 작성 진행률" })).toHaveAttribute("aria-valuemax", "3");
  await expect(page.getByRole("navigation", { name: "모바일 주요 메뉴" })).toBeHidden();
  await page.getByRole("button", { name: "일본", exact: true }).click();
  await page.getByRole("button", { name: "2박 3일" }).click();
  await planStepNavigation.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "혼자" }).click();
  await page.getByRole("button", { name: "문화" }).click();
  await expect(page.getByRole("button", { name: /직접 일정 채우기/ })).toHaveAttribute("aria-pressed", "true");
  await planStepNavigation.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "일정 만들기", exact: true }).click();

  await expect(page).toHaveURL(/\/studio\/travels\/\d+\/edit\?plan=1$/, { timeout: 30_000 });
  const travelId = Number(page.url().match(/\/travels\/(\d+)\/edit/)?.[1]);
  expect(travelId).toBeGreaterThan(0);
  await expect(page.getByRole("heading", { name: "일본 3일 여행" })).toBeVisible();
  const workspaceTabs = page.getByRole("tablist", { name: "여행 작업", exact: true });
  // The trip starts today, so the itinerary opens first; the tabs still follow the
  // usual preparation order: flights, packing, budget, itinerary.
  await expect(workspaceTabs.getByRole("tab")).toHaveText(["항공권", "준비물", "예산·예약", "일정", "사진·메모", "여행 정보"]);
  await expect(workspaceTabs.getByRole("tab", { name: "일정", exact: true })).toHaveAttribute("aria-selected", "true");
  // Weather stays visible above every tab.
  const weather = page.getByRole("region", { name: /비 예보 1일/ });
  await expect(weather).toBeVisible();
  await expect(weather.getByRole("list", { name: "날짜별 날씨" }).getByRole("listitem")).toHaveCount(3);
  await page.setViewportSize({ width: 320, height: 740 });
  const dayBadges = page.locator(".plan-itinerary__days .plan-day-weather");
  await expect(dayBadges).toHaveCount(3);
  for (const badge of await dayBadges.all()) {
    const contained = await badge.evaluate(element => {
      const tab = element.closest("button")!.getBoundingClientRect();
      const weather = element.getBoundingClientRect();
      return weather.left >= tab.left && weather.right <= tab.right
        && weather.top >= tab.top && weather.bottom <= tab.bottom;
    });
    expect(contained).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await workspaceTabs.getByRole("tab", { name: "항공권", exact: true }).click();
  await expect(page.getByRole("heading", { name: "항공권 예약" })).toBeVisible();
  await expect(weather).toBeVisible();
  await expect(page.getByRole("combobox", { name: "출발 공항 검색" })).toHaveValue("서울 · 서울 모든 공항");
  const destinationAirport = page.getByRole("combobox", { name: "도착 공항 검색" });
  await expect(destinationAirport).toHaveValue("도쿄 · 도쿄 모든 공항");
  await destinationAirport.fill("나리타");
  await page.getByRole("option", { name: /나리타국제공항.*NRT/ }).click();
  await expect(destinationAirport).toHaveValue("도쿄 · 나리타국제공항");
  await expect(page.getByRole("link", { name: /이 일정으로 항공권 찾기/ })).toHaveAttribute("href", /skyscanner\.co\.kr\/transport\/flights\/sel\/nrt\//);
  await destinationAirport.fill("Cairo");
  await page.getByRole("option", { name: /Cairo International Airport.*CAI/ }).click();
  await expect(destinationAirport).toHaveValue("Cairo · Cairo International Airport");
  await expect(page.getByRole("link", { name: /이 일정으로 항공권 찾기/ })).toHaveAttribute("href", /skyscanner\.co\.kr\/transport\/flights\/sel\/cai\//);
  await page.getByRole("button", { name: /다음 단계\s*준비물 챙기기/ }).click();
  await expect(workspaceTabs.getByRole("tab", { name: "준비물", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "여행 준비 체크리스트" })).toBeVisible();
  await expect(page.locator(".travel-checklist__items li")).toHaveCount(6);
  const checklistFilters = page.getByRole("group", { name: "준비 항목 보기" });
  await checklistFilters.getByRole("button", { name: "완료 0", exact: true }).click();
  await expect(page.getByText("아직 완료한 항목이 없습니다. 챙긴 항목에 체크해 주세요.")).toBeVisible();
  await checklistFilters.getByRole("button", { name: "전체 6", exact: true }).click();
  await page.getByRole("button", { name: "항공·교통편 확인 완료로 변경" }).click();
  await expect(page.locator(".travel-checklist__items li").first()).toHaveClass(/is-complete/);
  await checklistFilters.getByRole("button", { name: "남은 항목 5", exact: true }).click();
  await expect(page.locator(".travel-checklist__items li")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "항공·교통편 확인 미완료로 변경" })).toHaveCount(0);
  await checklistFilters.getByRole("button", { name: "완료 1", exact: true }).click();
  await expect(page.locator(".travel-checklist__items li")).toHaveCount(1);
  const newChecklistItem = page.getByRole("textbox", { name: "새 준비 항목" });
  const checklistTitle = "공항철도 예약 확인서와 여권 사본 챙기기 ReservationConfirmationABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  await newChecklistItem.fill(checklistTitle);
  await page.getByRole("combobox", { name: "항목 분류" }).selectOption("RESERVATION");
  let taskRequests = 0;
  let releaseTaskRequest!: () => void;
  const taskGate = new Promise<void>((resolve) => { releaseTaskRequest = resolve; });
  await page.route("**/api/private/travels/*/tasks", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    taskRequests += 1;
    if (taskRequests === 2) return route.fulfill({ json: { success: true, data: null, message: null } });
    if (taskRequests > 1) return route.continue();
    await taskGate;
    return route.fulfill({ status: 503, json: { success: false, data: null, message: "준비 항목 저장을 다시 시도해 주세요." } });
  });
  // Korean composition confirmation must not submit a partially composed title.
  await newChecklistItem.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(newChecklistItem).toBeEnabled();
  expect(taskRequests).toBe(0);
  // Two key events in the same browser turn must still make only one request.
  await newChecklistItem.evaluate((input) => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await expect.poll(() => taskRequests).toBe(1);
  await expect(newChecklistItem).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "항목 분류" })).toBeDisabled();
  releaseTaskRequest();
  await expect(page.getByRole("region", { name: "여행 준비 체크리스트" }).getByRole("alert")).toContainText("준비 항목 저장을 다시 시도해 주세요.");
  await expect(newChecklistItem).toHaveValue(checklistTitle);
  await expect(page.getByRole("combobox", { name: "항목 분류" })).toHaveValue("RESERVATION");
  const addChecklistItem = page.getByRole("button", { name: "추가", exact: true });
  await expect(addChecklistItem).toBeEnabled();
  await addChecklistItem.click();
  await expect(page.getByRole("region", { name: "여행 준비 체크리스트" }).getByRole("alert")).toContainText("저장된 준비 항목을 확인하지 못했습니다");
  await expect(newChecklistItem).toHaveValue(checklistTitle);
  await expect(checklistFilters.getByRole("button", { name: "완료 1", exact: true })).toHaveAttribute("aria-pressed", "true");
  await addChecklistItem.click();
  const savedChecklistTitle = page.getByText(checklistTitle, { exact: true });
  await expect(savedChecklistTitle).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  const checklistLayout = await savedChecklistTitle.evaluate((title) => {
    const row = title.closest("li")!;
    const toggle = row.querySelector("button")!.getBoundingClientRect();
    const remove = row.querySelector(".travel-checklist__delete")!.getBoundingClientRect();
    return {
      titleWidth: title.clientWidth, contentWidth: title.scrollWidth,
      titleHeight: title.clientHeight, contentHeight: title.scrollHeight,
      toggleHeight: toggle.height, toggleRight: toggle.right, deleteLeft: remove.left,
      deleteWidth: remove.width, deleteHeight: remove.height,
      pageWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth,
    };
  });
  expect(checklistLayout.contentWidth).toBeLessThanOrEqual(checklistLayout.titleWidth + 1);
  expect(checklistLayout.contentHeight).toBeLessThanOrEqual(checklistLayout.titleHeight + 1);
  expect(checklistLayout.toggleHeight).toBeGreaterThanOrEqual(44);
  expect(checklistLayout.deleteLeft).toBeGreaterThanOrEqual(checklistLayout.toggleRight);
  expect(checklistLayout.deleteWidth).toBeGreaterThanOrEqual(44);
  expect(checklistLayout.deleteHeight).toBeGreaterThanOrEqual(44);
  expect(checklistLayout.pageWidth).toBeLessThanOrEqual(checklistLayout.viewportWidth + 1);
  await page.getByRole("region", { name: "여행 준비 체크리스트" }).screenshot({ path: "test-results/checklist-mobile.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(taskRequests).toBe(3);
  await expect(checklistFilters.getByRole("button", { name: "남은 항목 6", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".travel-checklist__items li")).toHaveCount(6);
  await checklistFilters.getByRole("button", { name: "전체 7", exact: true }).click();
  await expect(page.locator(".travel-checklist__items li")).toHaveCount(7);
  await expect(newChecklistItem).toHaveValue("");
  await workspaceTabs.getByRole("tab", { name: "예산·예약", exact: true }).click();
  await expect(page.getByRole("heading", { name: "예산과 예약" })).toBeVisible();
  const exportExpenses = page.getByRole("button", { name: "비용 내역 CSV 다운로드" });
  await expect(exportExpenses).toBeDisabled();
  await page.getByRole("spinbutton", { name: "총예산" }).fill("1500000");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText("₩1,500,000", { exact: true })).toBeVisible();
  // Cost saves must not replace a budget draft that has not been saved yet.
  await page.getByRole("spinbutton", { name: "총예산" }).fill("1800000");
  await page.getByRole("combobox", { name: "통화", exact: true }).selectOption("USD");
  await expect(page.getByRole("region", { name: "예산과 예약" }).getByRole("status")).toContainText("비용은 현재 저장된 KRW 기준입니다.");
  await page.locator("summary", { hasText: "비용 추가" }).click();
  await page.getByRole("textbox", { name: "새 비용 이름" }).fill("왕복 항공권");
  await page.getByRole("spinbutton", { name: "예상 비용" }).fill("450000");
  // Focusing an input must not hide a toolbar that reappears under the submit tap.
  await expect(workspaceTabs).toBeVisible();
  const expenseButton = page.getByRole("button", { name: "비용 추가", exact: true });
  let expenseRequests = 0;
  let releaseExpense!: () => void;
  const expenseGate = new Promise<void>(resolve => { releaseExpense = resolve; });
  await page.route("**/api/private/travels/*/planning/expenses", async route => {
    if (route.request().method() !== "POST") return route.continue();
    expenseRequests += 1;
    if (expenseRequests > 1) return route.continue();
    await expenseGate;
    return route.fulfill({ status: 503, json: { success: false, data: null, message: "비용 저장을 다시 시도해 주세요." } });
  });
  await expenseButton.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect.poll(() => expenseRequests).toBe(1);
  await expect(page.getByRole("textbox", { name: "새 비용 이름" })).toBeDisabled();
  await expect(exportExpenses).toBeDisabled();
  await expect(page.getByRole("spinbutton", { name: "총예산" })).toBeDisabled();
  releaseExpense();
  await expect(page.getByRole("region", { name: "예산과 예약" }).getByRole("alert")).toContainText("비용 저장을 다시 시도해 주세요.");
  await expect(page.getByRole("textbox", { name: "새 비용 이름" })).toHaveValue("왕복 항공권");
  await expect(page.getByRole("spinbutton", { name: "예상 비용" })).toHaveValue("450000");
  await expenseButton.evaluate((button) => button.scrollIntoView({ block: "center" }));
  await expenseButton.click();
  await expect(page.getByText("왕복 항공권", { exact: true })).toBeVisible();
  expect(expenseRequests).toBe(2);
  await expect(page.getByRole("spinbutton", { name: "총예산" })).toHaveValue("1800000");
  await expect(page.getByRole("combobox", { name: "통화", exact: true })).toHaveValue("USD");
  await expect(page.locator(".travel-expense-list li")).toHaveCount(1);
  await page.locator("summary", { hasText: "분류별 비용 요약" }).click();
  const expenseBreakdown = page.getByRole("list", { name: "분류별 비용", exact: true });
  await expect(expenseBreakdown).toContainText("교통");
  await expect(expenseBreakdown.locator("dd")).toHaveText(["₩450,000", "₩450,000"]);
  await page.getByRole("spinbutton", { name: "총예산" }).fill("1500000");
  await page.getByRole("combobox", { name: "통화", exact: true }).selectOption("KRW");
  await page.getByRole("button", { name: "왕복 항공권 수정" }).click();
  await page.getByRole("textbox", { name: "비용 이름 수정" }).fill("왕복 항공권·수하물");
  await page.getByRole("spinbutton", { name: "비용 금액 수정" }).fill("480000");
  await page.getByRole("button", { name: "변경 저장" }).click();
  await expect(page.getByText("왕복 항공권·수하물", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "왕복 항공권·수하물 결제 완료로 변경" }).click();
  await expect(expenseBreakdown.locator("dd")).toHaveText(["₩480,000", "₩0"]);
  await expect(expenseBreakdown).toContainText("1건");
  for (const expense of [
    { title: "공항철도", amount: "12000", category: "TRANSPORT" },
    { title: "첫날 점심", amount: "8000", category: "FOOD" },
  ]) {
    await page.getByRole("textbox", { name: "새 비용 이름" }).fill(expense.title);
    await page.getByRole("spinbutton", { name: "예상 비용" }).fill(expense.amount);
    await page.getByRole("combobox", { name: "비용 분류", exact: true }).selectOption(expense.category);
    await expenseButton.click();
    await expect(page.locator(".travel-expense-list")).toContainText(expense.title);
  }
  await expect(expenseBreakdown.locator("li")).toHaveCount(2);
  await expect(expenseBreakdown.locator("li").first()).toContainText("2건");
  await expect(expenseBreakdown.locator("dd")).toHaveText(["₩492,000", "₩12,000", "₩8,000", "₩8,000"]);
  const downloadEvent = page.waitForEvent("download");
  await exportExpenses.click();
  const expenseDownload = await downloadEvent;
  expect(expenseDownload.suggestedFilename()).toMatch(/^travel-\d+-expenses\.csv$/);
  const csv = await readFile((await expenseDownload.path())!, "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain('"왕복 항공권·수하물","교통",480000,"KRW","결제 완료"');
  expect(csv).toContain('"공항철도","교통",12000,"KRW","미결제"');
  expect(csv).toContain('"첫날 점심","식비",8000,"KRW","미결제"');
  expect(csv.trim().split("\r\n")).toHaveLength(4);
  await page.getByRole("spinbutton", { name: "총예산" }).fill("200000");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator(".travel-budget-summary__progress")).toContainText("250% 사용 예정");
  await expect(page.locator(".travel-budget-summary__progress i")).toHaveAttribute("style", "width: 100%;");
  expect(await expenseBreakdown.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.locator(".travel-expense-breakdown").screenshot({ path: "test-results/expense-breakdown-mobile.png" });
  await page.locator("summary", { hasText: "예약 추가" }).click();
  await page.getByRole("textbox", { name: "새 예약 이름" }).fill("도쿄 호텔 체크인");
  const reservationButton = page.getByRole("button", { name: "예약 추가", exact: true });
  await reservationButton.evaluate((button) => button.scrollIntoView({ block: "center" }));
  await reservationButton.click();
  await expect(page.getByText("도쿄 호텔 체크인", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "도쿄 호텔 체크인 수정" }).click();
  await page.getByRole("textbox", { name: "예약 이름 수정" }).fill("시부야 호텔 체크인");
  await page.getByRole("textbox", { name: "예약 메모 수정" }).fill("15시 이후 체크인");
  await page.getByRole("button", { name: "변경 저장" }).click();
  await expect(page.getByText("시부야 호텔 체크인", { exact: true })).toBeVisible();
  await expect(page.getByText("15시 이후 체크인", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "시부야 호텔 체크인 예약 확정으로 변경" }).click();
  await expect(page).toHaveURL(/#travel-budget$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "예산과 예약" })).toBeVisible();
  await expect(page.getByText("왕복 항공권·수하물", { exact: true })).toBeVisible();
  await workspaceTabs.getByRole("tab", { name: "일정", exact: true }).click();
  await page.locator(".editor-stop__summary").first().click();
  await expect(page.getByRole("button", { name: "이 변경안 적용" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /DAY 1/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "장소 이름" }).first()).toHaveValue("1일차 · 장소를 골라주세요");
  await expect(page.getByText("선택 완료", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "맛집", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "숙소", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /지도에서 직접 찾기/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Google 지도에서 직접 찾아보기/ }).first()).toHaveAttribute("href", /google\.com\/maps\/search/);
  await page.getByLabel("시작 시간").first().fill("09:30");
  await page.getByLabel("머무는 시간").first().selectOption("120");
  await expect(page.getByText("11:30", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "방문할 장소 검색" }).first().fill("도쿄역");
  await page.getByRole("button", { name: "검색", exact: true }).first().click();
  await page.getByRole("button", { name: /도쿄역.*일정에 담기/ }).click();
  await expect(page.getByRole("textbox", { name: "장소 이름" }).first()).toHaveValue("도쿄역");
  await expect(page.getByText("일본 도쿄도 지요다구 마루노우치 1초메", { exact: true })).toBeVisible();
  await expect(page.locator(".place-picker__map")).toHaveCount(0);
  await page.getByRole("button", { name: "위치 조정", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "지도에서 위치 조정" })).toBeVisible();
  await expect(page.locator(".place-map-dialog__pin")).toBeVisible();
  const mapSheet = await page.locator(".place-map-dialog__sheet").boundingBox();
  expect(mapSheet?.width).toBeGreaterThanOrEqual(389);
  expect(mapSheet?.height).toBeGreaterThanOrEqual(843);
  await page.getByRole("button", { name: "지도 닫기" }).click();
  await page.getByRole("button", { name: "식사 일정 추가" }).click();
  await expect(page.getByRole("textbox", { name: "방문할 장소 검색" })).toBeFocused();
  await expect(page.getByRole("textbox", { name: "장소 이름" })).toHaveCount(1);
  await page.getByRole("button", { name: "맛집", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "현지 음식", exact: true })).toBeVisible();
  const detailedRecommendation = page.waitForRequest((request) => request.url().includes("/api/places/recommend?") && request.url().includes("detail=japanese"));
  await page.getByRole("button", { name: "일식", exact: true }).click();
  await detailedRecommendation;
  await expect(page.getByText("취향·동선 추천순", { exact: true })).toBeVisible();
  await expect(page.getByText(/맛집 취향과 잘 맞음/)).toBeVisible();
  await expect(page.getByText("현지명 · 丸の内食堂", { exact: true })).toBeVisible();
  await expect(page.getByText("일식 메뉴를 주로 제공하는 음식점입니다.", { exact: true })).toBeVisible();
  await expect(page.getByText(/영업시간 Mo-Su 11:00-22:00/)).toBeVisible();
  await expect(page.getByText("음식 종류 일식", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Google 지도에서 사진·후기 보기/ })).toHaveAttribute("href", /google\.com\/maps\/search/);
  const recommendationCard = await page.locator(".place-picker__result-card").first().boundingBox();
  expect(recommendationCard?.x).toBeGreaterThanOrEqual(0);
  expect((recommendationCard?.x ?? 0) + (recommendationCard?.width ?? 0)).toBeLessThanOrEqual(390);
  await page.getByRole("tab", { name: /DAY 2/ }).click();
  await expect(page.getByRole("button", { name: "전날 일정 복사" })).toBeVisible();
  await page.getByRole("button", { name: "전날 일정 복사" }).click();
  await page.locator(".editor-stop__summary").first().click();
  await expect(page.getByRole("textbox", { name: "장소 이름" })).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "장소 이름" })).toHaveValue("도쿄역");
  await page.getByRole("textbox", { name: "장소 이름" }).fill("도쿄 국립박물관");
  await page.getByRole("button", { name: "예보 다시 확인" }).click();
  await expect(page.getByText("실내 일정과 야외 일정을 맞바꿨어요")).toBeVisible();
  await page.getByRole("button", { name: "이 변경안 적용" }).click();
  await expect(page.locator(".editor-stop__summary").filter({ hasText: "도쿄 국립박물관" })).toBeVisible();
  await page.getByRole("button", { name: "변경 전으로 되돌리기" }).click();
  await expect(page.locator(".editor-stop__summary").filter({ hasText: "도쿄역" })).toBeVisible();
  await page.locator(".editor-savebar").getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText("서버에 저장됨", { exact: true })).toBeVisible();

  await page.goto("/studio");
  const activeTrip = page.getByRole("region", { name: "일본 3일 여행" });
  await expect(activeTrip.locator("img").first()).toHaveAttribute("loading", "eager");
  await expect(activeTrip).toContainText("여행 중");
  await expect(activeTrip.getByRole("link", { name: /오늘 일정 보기/ })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "모바일 주요 메뉴" }).getByRole("link", { name: "내 여행" })).toHaveAttribute("href", "/studio");

  const layout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);

  const finishResponse = await page.request.put(`/api/private/travels/${travelId}`, {
    data: {
      title: "다녀온 일본 여행",
      description: "계획대로 걷고 돌아온 여행",
      startDate: koreaToday,
      endDate: koreaToday,
      coverImageUrl: null,
      visibility: "PRIVATE",
      places: [{
        country: { iso2Code: "JP", iso3Code: "JPN", nameEn: "Japan", nameKo: "일본", latitude: 36.204824, longitude: 138.252924 },
        city: { nameEn: "Tokyo", nameKo: "도쿄", latitude: 35.6762, longitude: 139.6503 },
        placeName: "도쿄역",
        latitude: 35.681236,
        longitude: 139.767125,
        visitedAt: koreaToday,
        memo: "실제로 다녀온 첫 장소",
      }],
      photos: [],
    },
  });
  expect(finishResponse.status()).toBe(200);
  await page.evaluate((key) => window.localStorage.removeItem(key), `travel-globe:draft:${username}:${travelId}`);
  await page.goto("/studio");
  const finishingTrip = page.getByRole("region", { name: "다녀온 일본 여행" });
  await expect(finishingTrip).toContainText("여행 중");
  await finishingTrip.getByRole("link", { name: /오늘 일정 보기/ }).click();
  await page.getByRole("link", { name: "계획 편집", exact: true }).click();
  await page.getByRole("tablist", { name: "여행 작업", exact: true }).getByRole("tab", { name: "여행 정보", exact: true }).click();
  await page.getByRole("group", { name: "여행 기록 공개 범위" }).getByRole("button", { name: /^전체 공개/ }).click();
  await page.locator(".editor-savebar").getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText("서버에 저장됨", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: /공개 기록 보기/ }).click();
  await expect(page).toHaveURL(new RegExp(`/${username}/travel/${travelId}$`), { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "다녀온 일본 여행" })).toBeVisible();
});

function addDays(value: string, amount: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
