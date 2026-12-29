import pytest

from app.web_pages import build_privacy_policy_html, build_terms_html


@pytest.mark.parametrize("recipient", ["Anthropic", "Replicate", "Apple 로그인", "Google 로그인"])
def test_privacy_policy_names_who_receives_personal_data(recipient):
    assert recipient in build_privacy_policy_html("꿈드림", "help@example.com")


def test_privacy_policy_covers_chat_and_ai_consent():
    policy = build_privacy_policy_html("꿈드림", "help@example.com")

    assert "채팅 메시지" in policy
    assert "동의한 경우에만" in policy


def test_terms_offer_both_sign_in_methods():
    assert "Apple 또는 Google 계정" in build_terms_html("꿈드림", "help@example.com")
