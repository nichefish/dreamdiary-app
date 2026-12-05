package io.nicheblog.dreamdiary.feature.journal.search;

import io.nicheblog.dreamdiary.infrastructure.search.journal.JournalSearchJdbcDocumentSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static io.nicheblog.dreamdiary.feature.journal.search.JournalSearchTestDatabase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 활성 원본·직접 Reflection·소유자 경계를 가상 데이터로 검증한다. */
class JournalSearchJdbcDocumentSourceTest {
    private JournalSearchTestDatabase db;
    private JournalSearchJdbcDocumentSource source;

    @BeforeEach
    void setUp() {
        db = new JournalSearchTestDatabase();
        db.insertEntry();
        source = new JournalSearchJdbcDocumentSource(db.dataSource);
    }

    @Test
    void includesOnlyOwnedActiveReflectionsDirectlyAttachedToTheMatchingType() {
        reflection(1, FIXTURE_OWNER, "JOURNAL_DIARY", null);
        reflection(2, FIXTURE_OTHER_OWNER, "JOURNAL_DIARY", null);
        reflection(3, FIXTURE_OWNER, "JOURNAL_DREAM", null);
        reflection(4, FIXTURE_OWNER, "JOURNAL_REFLECTION", null);
        reflection(5, FIXTURE_OWNER, "JOURNAL_DIARY", "2000-01-01 00:00:00");
        var document = source.load(FIXTURE_ENTRY_ID);
        assertFalse(document.deleted());
        assertEquals(FIXTURE_OWNER, document.owner());
        assertEquals(FIXTURE_TITLE, document.title());
        assertEquals(FIXTURE_BODY, document.content());
        assertEquals(List.of(FIXTURE_REFLECTION_BODY), document.reflectionContents());
        assertFalse(document.toString().contains(FIXTURE_BODY));
    }

    @Test
    void convertsEntryAndReflectionHtmlWithoutMutatingStoredSource() {
        db.jdbc.update("UPDATE journal_entry SET content=? WHERE id=?",FIXTURE_HTML_BODY,FIXTURE_ENTRY_ID);
        db.jdbc.update("INSERT INTO journal_reflection VALUES(?,?,?,?,?,?,NULL)",1,FIXTURE_OWNER,
                FIXTURE_ENTRY_ID,"JOURNAL_DIARY",FIXTURE_HTML_REFLECTION,1);
        var document=source.load(FIXTURE_ENTRY_ID);
        assertEquals(FIXTURE_TEXT_BODY,document.content());
        assertEquals(List.of(FIXTURE_TEXT_REFLECTION),document.reflectionContents());
        assertEquals(FIXTURE_HTML_BODY,db.jdbc.queryForObject("SELECT content FROM journal_entry WHERE id=?",String.class,FIXTURE_ENTRY_ID));
        assertEquals(FIXTURE_HTML_REFLECTION,db.jdbc.queryForObject("SELECT content FROM journal_reflection WHERE id=1",String.class));
        assertEquals(FIXTURE_TITLE,document.title());
    }

    @Test
    void preservesNullEmptyPlainTextEscapedMarkupAndLiteralBackslashes() {
        final String FIXTURE_ESCAPED="<p>&lt;span&gt; &quot;QUARTZ&quot; &amp; 기차&nbsp;여행</p>";
        final String FIXTURE_ESCAPED_TEXT="<span> \"QUARTZ\" & 기차 여행";
        final String FIXTURE_LITERAL="C:\\notes\\new + \\n";
        String[][] cases={{null,null},{"",""},{FIXTURE_BODY,FIXTURE_BODY},
                {FIXTURE_ESCAPED,FIXTURE_ESCAPED_TEXT},{FIXTURE_LITERAL,FIXTURE_LITERAL}};
        for(String[] fixture:cases) {
            db.jdbc.update("UPDATE journal_entry SET content=? WHERE id=?",fixture[0],FIXTURE_ENTRY_ID);
            assertEquals(fixture[1],source.load(FIXTURE_ENTRY_ID).content());
        }
    }

    @Test
    void separatesBlocksAndOmitsNonTextScriptAndStyleNodes() {
        final String FIXTURE_BLOCKS="<p>도서</p><p>관</p><script>fixtureScript</script><style>.fixtureStyle{}</style><ul><li>기차</li><li>여행</li></ul>";
        final String FIXTURE_BLOCK_TEXT="도서 관 기차 여행";
        db.jdbc.update("UPDATE journal_entry SET content=? WHERE id=?",FIXTURE_BLOCKS,FIXTURE_ENTRY_ID);
        assertEquals(FIXTURE_BLOCK_TEXT,source.load(FIXTURE_ENTRY_ID).content());
    }

    @Test
    void deletedEntryChapterAndDayEachProduceAnEmptyVersionTombstone() {
        for (String table : List.of("journal_entry", "journal_chapter", "journal_day")) {
            db.jdbc.update("UPDATE " + table + " SET deleted_at=CURRENT_TIMESTAMP");
            var document = source.load(FIXTURE_ENTRY_ID);
            assertTrue(document.deleted(), table);
            assertNull(document.owner());
            assertNull(document.content());
            assertTrue(document.reflectionContents().isEmpty());
            db.jdbc.update("UPDATE " + table + " SET deleted_at=NULL");
        }
    }

    @Test
    void missingEntryAndOrphanChapterAreExcluded() {
        assertTrue(source.load(FIXTURE_ENTRY_ID + 1).deleted());
        db.jdbc.update("UPDATE journal_chapter SET journal_day_id=NULL");
        assertTrue(source.load(FIXTURE_ENTRY_ID).deleted());
    }

    private void reflection(int id, String owner, String type, String deletedAt) {
        db.jdbc.update("INSERT INTO journal_reflection VALUES(?,?,?,?,?,?,?)", id, owner,
                FIXTURE_ENTRY_ID, type, FIXTURE_REFLECTION_BODY, id, deletedAt);
    }
}
