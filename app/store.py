"""文档存储：一张 docs 表（path → JSON）。默认 SQLite，设置 DATABASE_URL 即用 Postgres。"""
from __future__ import annotations
import os, json, time
from sqlalchemy import create_engine, String, Text, BigInteger, select, delete
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, Session


class Base(DeclarativeBase):
    pass


class Doc(Base):
    __tablename__ = "docs"
    path: Mapped[str] = mapped_column(String(512), primary_key=True)
    parent: Mapped[str] = mapped_column(String(512), index=True)
    data: Mapped[str] = mapped_column(Text)
    updated: Mapped[int] = mapped_column(BigInteger)


def _url() -> str:
    u = os.environ.get("DATABASE_URL")
    if u:
        if u.startswith("postgres://"):
            u = "postgresql+psycopg://" + u[len("postgres://"):]
        elif u.startswith("postgresql://"):
            u = "postgresql+psycopg://" + u[len("postgresql://"):]
        return u
    d = os.environ.get("DATA_DIR", "./data")
    os.makedirs(d, exist_ok=True)
    return f"sqlite:///{os.path.join(d, 'workbench.db')}"


class Store:
    def __init__(self, url: str | None = None):
        self.engine = create_engine(url or _url(), pool_pre_ping=True)
        Base.metadata.create_all(self.engine)

    @staticmethod
    def _parent(path: str) -> str:
        return path.rsplit("/", 1)[0] if "/" in path else ""

    def get(self, path: str):
        with Session(self.engine) as s:
            d = s.get(Doc, path)
            return json.loads(d.data) if d else None

    def set(self, path: str, value) -> None:
        raw = json.dumps(value, ensure_ascii=False)
        with Session(self.engine) as s:
            d = s.get(Doc, path)
            if d:
                d.data, d.updated = raw, int(time.time() * 1000)
            else:
                s.add(Doc(path=path, parent=self._parent(path), data=raw, updated=int(time.time() * 1000)))
            s.commit()

    def delete(self, path: str) -> None:
        with Session(self.engine) as s:
            s.execute(delete(Doc).where(Doc.path == path))
            s.commit()

    def list(self, parent: str) -> list[str]:
        parent = parent.rstrip("/")
        with Session(self.engine) as s:
            return [r[0] for r in s.execute(select(Doc.path).where(Doc.parent == parent).order_by(Doc.path))]
