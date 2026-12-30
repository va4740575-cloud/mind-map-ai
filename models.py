from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class MindMapNode(BaseModel):
    id: str
    label: str
    note: str = ""
    color: Optional[str] = None
    collapsed: bool = False
    children: List["MindMapNode"] = Field(default_factory=list)


MindMapNode.model_rebuild()


class GenerateRequest(BaseModel):
    topic: str = Field(..., min_length=1, max_length=12000)
    depth: int = Field(default=3, ge=2, le=4)
    style: Literal["short_notes", "balanced", "study", "brainstorm", "project"] = "short_notes"
    api_key: Optional[str] = Field(default=None, max_length=300)
    save: bool = True


class ExpandNodeRequest(BaseModel):
    map_title: str = Field(..., min_length=1, max_length=300)
    node_label: str = Field(..., min_length=1, max_length=300)
    path: List[str] = Field(default_factory=list)
    existing_children: List[str] = Field(default_factory=list)
    api_key: Optional[str] = Field(default=None, max_length=300)


class CreateMapRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    prompt: str = ""
    source: Literal["manual", "openai", "fallback"] = "manual"
    root: MindMapNode


class UpdateMapRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    root: Optional[MindMapNode] = None


class MapSummary(BaseModel):
    id: str
    title: str
    prompt: str
    source: str
    node_count: int
    created_at: str
    updated_at: str


class MapDetail(MapSummary):
    root: MindMapNode
    notice: Optional[str] = None


class ExpandNodeResponse(BaseModel):
    children: List[MindMapNode]
    source: str
    notice: Optional[str] = None
