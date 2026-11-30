"""Exercise the official event, live readings, and simulator in a mobile viewport."""
import asyncio
import os
from playwright.async_api import async_playwright, expect

URL = os.getenv("ADC_URL", "https://sailorempresa.github.io/antes-do-corte-rs/")

async def verify(browser, device):
    context = await browser.new_context(**device, locale="pt-BR", timezone_id="America/Sao_Paulo")
    page = await context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    assert (await page.goto(URL, wait_until="domcontentloaded")).ok
    await expect(page.locator("#overview-level .metric")).to_contain_text("m")
    await expect(page.locator("#rain-totals strong").last).to_contain_text("mm")
    await page.get_by_role("link", name="Depois", exact=True).tap()
    await expect(page.locator("#case-stage")).to_contain_text("17,10 m")
    assert await page.locator("#case-rail button").count() == 6
    await page.locator("#case-rail button").nth(1).tap()
    await expect(page.locator("#case-stage")).to_contain_text("19,65 m")
    await page.locator("#case-rail button").last.tap()
    await expect(page.locator("#case-stage")).to_contain_text("540 pessoas")
    await page.locator("#retrospective summary").tap()
    await expect(page.locator("#retrospective-result")).to_contain_text("60 min antes")
    await page.locator("#retrospective-minutes").fill("200")
    await expect(page.locator("#retrospective-result")).to_contain_text("20 min depois")
    await page.get_by_role("button", name="06h–12h").tap()
    await expect(page.locator("#replay")).to_contain_text("1,37 m abaixo")
    await expect(page.locator("#case-exposure")).to_contain_text("116 imóveis")
    await page.locator("#case-exposure select").select_option("24")
    await expect(page.locator("#case-exposure")).to_contain_text("179 imóveis")
    await page.get_by_text("Ver os 11 pontos interditados em Lajeado").tap()
    assert await page.locator("#case-city-roads li").count() == 11
    await page.get_by_role("link", name="Durante", exact=True).tap()
    await expect(page.locator("#recent-levels canvas")).to_be_visible()
    assert await page.locator("#recent-levels tr").count() > 25
    await expect(page.locator("#result .metric")).to_have_text("Faltam 15 min")
    await page.locator("#notice").fill("08:10")
    await expect(page.locator("#result .metric")).to_have_text("Sobram 5 min")
    await page.locator("#add-route").tap()
    await expect(page.locator("#result .metric")).to_have_text("Sobram 25 min")
    await page.locator("#restore-scenario").tap()
    await expect(page.locator("#result .metric")).to_have_text("Faltam 15 min")
    assert await page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    await page.goto(URL + "caixa.html")
    await expect(page.locator("#receipt")).to_contain_text("HTTP 202")
    await expect(page.locator("#receipt")).to_contain_text("1 duplicata bloqueada")
    assert not errors, errors
    await context.close()
    print("Aprovado em tela e toque de iPhone 13 emulado", flush=True)

async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(args=["--no-sandbox"])
        await verify(browser, playwright.devices["iPhone 13"])
        await browser.close()

asyncio.run(main())
