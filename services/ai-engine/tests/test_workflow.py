import pytest
from app.graph.workflow import findly_workflow


@pytest.mark.asyncio
async def test_langgraph_workflow_runs_end_to_end_gracefully():
    initial_state = {
        "item_id": "00000000-0000-0000-0000-000000000001",
        "institution_id": "00000000-0000-0000-0000-000000000010",
        "campus_id": "00000000-0000-0000-0000-000000000020",
        "type": "lost",
        "title": "Navy Blue Herschel Backpack",
        "category": "Backpack",
        "description": "Navy blue backpack lost on the 2nd floor of Central Library.",
        "color": "Navy Blue",
        "brand": "Herschel",
        "building": "Central Library",
        "image_urls": [],
        "idempotency_key": "test-run-1",
        "retry_count": 0,
        "max_retries": 2,
        "is_simulated": False,
        "agent_trace": [],
    }
    res = await findly_workflow.ainvoke(initial_state, config={"configurable": {"thread_id": "test-run-1"}})
    trace = res.get("agent_trace", [])
    agent_names = [t.get("agent") for t in trace]
    assert "Supervisor Agent" in agent_names
    assert "Vision Intelligence Agent" in agent_names
    assert "Semantic Matching Agent" in agent_names
    assert res.get("vision_output") is not None
