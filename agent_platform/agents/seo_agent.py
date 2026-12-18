import requests
from bs4 import BeautifulSoup
import urllib.parse
from .base_agent import BaseAgent
from typing import Dict, Any

class SeoAgent(BaseAgent):
    """
    SEO Agent: Performs automated on-page technical SEO audits, Google PageSpeed analysis,
    and meta-tag / sitemap inspections without requiring paid third-party SEO tools.
    """
    def __init__(self):
        super().__init__(
            name="seo_agent",
            description="Analyzes website SEO metrics, title/meta tags, sitemaps, headers, and Core Web Vitals."
        )

    def execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        url = params.get("url") or params.get("domain") or "https://example.com"
        if not url.startswith("http://") and not url.startswith("https://"):
            url = f"https://{url}"

        action = params.get("action", "audit")

        if action in ["audit", "analyze", "check"]:
            return self._audit_url(url)
        elif action == "sitemap":
            return self._check_sitemap(url)
        else:
            return self._audit_url(url)

    def _audit_url(self, url: str) -> Dict[str, Any]:
        try:
            headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Agentic-SEO-Bot/1.0"}
            resp = requests.get(url, headers=headers, timeout=10)
            status_code = resp.status_code
            soup = BeautifulSoup(resp.text, "html.parser")

            title = soup.find("title")
            title_text = title.get_text().strip() if title else None
            meta_desc = soup.find("meta", attrs={"name": "description"})
            desc_text = meta_desc.get("content", "").strip() if meta_desc else None
            canonical = soup.find("link", attrs={"rel": "canonical"})
            canonical_url = canonical.get("href") if canonical else None

            h1_tags = [h1.get_text().strip() for h1 in soup.find_all("h1")]
            h2_tags = [h2.get_text().strip() for h2 in soup.find_all("h2")[:5]]
            images = soup.find_all("img")
            missing_alt = sum(1 for img in images if not img.get("alt"))

            # Free Google PageSpeed Insights API call (Public API, zero-cost)
            pagespeed_score = None
            try:
                ps_url = f"https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url={urllib.parse.quote(url)}&strategy=mobile"
                ps_resp = requests.get(ps_url, timeout=12)
                if ps_resp.status_code == 200:
                    ps_data = ps_resp.json()
                    perf_score = ps_data.get("lighthouseResult", {}).get("categories", {}).get("performance", {}).get("score")
                    if perf_score is not None:
                        pagespeed_score = int(perf_score * 100)
            except Exception:
                pagespeed_score = "Check timed out (Public PSI)"

            recommendations = []
            if not title_text:
                recommendations.append("Missing <title> tag.")
            elif len(title_text) < 30 or len(title_text) > 60:
                recommendations.append(f"Title length ({len(title_text)} chars) outside optimal 30-60 range.")

            if not desc_text:
                recommendations.append("Missing meta description.")
            elif len(desc_text) < 120 or len(desc_text) > 160:
                recommendations.append(f"Meta description ({len(desc_text)} chars) outside optimal 120-160 range.")

            if len(h1_tags) == 0:
                recommendations.append("No <h1> tag found.")
            elif len(h1_tags) > 1:
                recommendations.append(f"Multiple <h1> tags found ({len(h1_tags)}). Recommended: exactly 1.")

            if missing_alt > 0:
                recommendations.append(f"{missing_alt} images missing 'alt' attributes.")

            return {
                "target_url": url,
                "status_code": status_code,
                "title": title_text,
                "meta_description": desc_text,
                "canonical_url": canonical_url,
                "h1_count": len(h1_tags),
                "h1_samples": h1_tags[:2],
                "h2_count": len(soup.find_all("h2")),
                "total_images": len(images),
                "images_missing_alt": missing_alt,
                "mobile_pagespeed_score": pagespeed_score,
                "seo_health_score": max(20, 100 - (len(recommendations) * 15)),
                "recommendations": recommendations if recommendations else ["SEO structure looks excellent!"]
            }
        except Exception as e:
            return {"error": f"Failed to audit SEO for {url}: {str(e)}"}

    def _check_sitemap(self, url: str) -> Dict[str, Any]:
        parsed = urllib.parse.urlparse(url)
        sitemap_url = f"{parsed.scheme}://{parsed.netloc}/sitemap.xml"
        try:
            resp = requests.get(sitemap_url, timeout=8)
            return {
                "sitemap_url": sitemap_url,
                "found": resp.status_code == 200,
                "status_code": resp.status_code,
                "content_length": len(resp.content)
            }
        except Exception as e:
            return {"error": f"Failed to fetch sitemap: {str(e)}"}
