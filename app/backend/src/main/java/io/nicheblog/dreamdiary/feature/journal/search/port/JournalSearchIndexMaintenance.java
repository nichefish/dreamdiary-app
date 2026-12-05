package io.nicheblog.dreamdiary.feature.journal.search.port;

import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchWrite;
import java.util.List;
import java.io.IOException;

/** 초기화 가시성과 제한된 대량 쓰기를 소유하는 검색 색인 유지 관리 포트. */
public interface JournalSearchIndexMaintenance {
    /** 본문·소유자를 포함하지 않는 색인 집계와 준비 상태. */
    record Status(boolean exists, boolean initialized, long activeDocuments, long tombstones) { }
    /** 상태만 읽는다. 색인이 없어도 생성하지 않는다. */
    Status status() throws IOException;
    /** 전체 재요청 전에 준비 상태를 해제한다. */
    void beginRebuild() throws IOException;
    /** 모든 요청의 검색 가시성이 확인된 뒤에만 준비 완료를 기록한다. */
    void completeRebuild() throws IOException;
    /** 일부 항목 실패도 호출 실패로 알린다. 동일 버전 재처리는 멱등이다. */
    void writeBatch(List<JournalSearchWrite> writes) throws IOException;
}
