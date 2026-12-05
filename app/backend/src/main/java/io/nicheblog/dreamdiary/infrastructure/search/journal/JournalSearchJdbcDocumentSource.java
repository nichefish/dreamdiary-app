package io.nicheblog.dreamdiary.infrastructure.search.journal;

import io.nicheblog.dreamdiary.feature.journal.search.model.JournalSearchDocument;
import io.nicheblog.dreamdiary.feature.journal.search.port.JournalSearchDocumentSource;
import org.jsoup.Jsoup;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;

/** 활성 일자·챕터·Primary와 같은 소유자의 직접 Reflection 원본을 읽고 본문 HTML을 검색 텍스트로 투영한다. */
@Component
public class JournalSearchJdbcDocumentSource implements JournalSearchDocumentSource {
    private final JdbcTemplate jdbc;

    /** outbox 워커와 같은 주 데이터 소스 연결을 사용한다. */
    public JournalSearchJdbcDocumentSource(@Qualifier("primaryDataSource") DataSource dataSource) {
        jdbc = new JdbcTemplate(dataSource);
    }

    /** 원본이 없거나 검색 대상에서 제외되면 개인 정보 없는 삭제 표식을 반환한다. */
    @Override
    public JournalSearchDocument load(int entryId) {
        var entries = jdbc.query("SELECT e.id,e.created_by,e.content_type,e.title,e.content FROM journal_entry e "
                        + "JOIN journal_chapter c ON c.id=e.journal_chapter_id AND c.deleted_at IS NULL "
                        + "JOIN journal_day d ON d.id=c.journal_day_id AND d.deleted_at IS NULL "
                        + "WHERE e.id=? AND e.deleted_at IS NULL AND e.content_type IN ('JOURNAL_DIARY','JOURNAL_DREAM')",
                (row, index) -> new JournalSearchDocument(row.getInt("id"), row.getString("created_by"),
                        row.getString("content_type"), row.getString("title"), row.getString("content"), java.util.List.of(), false), entryId);
        if (entries.isEmpty()) return JournalSearchDocument.tombstone(entryId);
        JournalSearchDocument entry = entries.get(0);
        var reflections = jdbc.query("SELECT content FROM journal_reflection WHERE ref_id=? AND ref_content_type=? "
                        + "AND created_by=? AND deleted_at IS NULL AND content IS NOT NULL ORDER BY sort_order,id",
                (row, index) -> toSearchText(row.getString("content")), entryId, entry.contentType(), entry.owner());
        return new JournalSearchDocument(entry.entryId(), entry.owner(), entry.contentType(), entry.title(),
                toSearchText(entry.content()), reflections, false);
    }

    /** 표시 텍스트와 블록 경계를 보존하고 태그·속성은 제외한다. null과 리터럴 역슬래시는 유지한다. */
    private static String toSearchText(String html) {
        return html == null ? null : Jsoup.parseBodyFragment(html).text();
    }
}
