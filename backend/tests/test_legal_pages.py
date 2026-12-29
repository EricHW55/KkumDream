import pytest

from app.web_pages import build_privacy_policy_html, build_terms_html


@pytest.mark.parametrize(
    "recipient",
    [
        "Anthropic",
        "Replicate",
        "Apple 로그인",
        "Google 로그인",
        "Fly.io",
        "Supabase",
        "Cloudflare R2",
    ],
)
def test_privacy_policy_names_who_receives_personal_data(recipient):
    assert recipient in build_privacy_policy_html("꿈드림", "help@example.com")


def test_privacy_policy_covers_chat_and_ai_consent():
    policy = build_privacy_policy_html("꿈드림", "help@example.com")

    assert "채팅 메시지" in policy
    assert "동의한 경우에만" in policy


@pytest.mark.parametrize(
    "contact",
    [
        "compliance@fly.io",
        "privacyquestions@cloudflare.com",
        "privacy@anthropic.com",
        "privacy@replicate.com",
        "firebase.google.com/support",
    ],
)
def test_privacy_policy_gives_a_contact_for_each_overseas_recipient(contact):
    policy = build_privacy_policy_html("꿈드림", "help@example.com")

    assert contact in policy.split("개인정보의 국외 이전")[1]


def test_privacy_policy_says_how_to_refuse_overseas_transfer():
    assert "이전 거부 방법" in build_privacy_policy_html("꿈드림", "help@example.com")


def test_terms_offer_both_sign_in_methods():
    assert "Apple 또는 Google 계정" in build_terms_html("꿈드림", "help@example.com")
