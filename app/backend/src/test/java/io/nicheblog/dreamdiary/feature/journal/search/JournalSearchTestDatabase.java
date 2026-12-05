package io.nicheblog.dreamdiary.feature.journal.search;

import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.UUID;

/** 개인 DB와 분리된 메모리 DB 및 가상 저널 데이터를 제공한다. */
public final class JournalSearchTestDatabase {
    public static final String FIXTURE_OWNER = "FIXTURE_OWNER_A";
    public static final String FIXTURE_OTHER_OWNER = "FIXTURE_OWNER_B";
    public static final int FIXTURE_ENTRY_ID = 101;
    public static final String FIXTURE_TITLE = "구름 지도";
    public static final String FIXTURE_BODY = "도서관에서 지도를 펼쳤다.";
    public static final String FIXTURE_REFLECTION_BODY = "기차 여행을 상상했다.";
    public static final String FIXTURE_BODY_KEYWORD = "도서관";
    public static final String FIXTURE_REFLECTION_KEYWORD = "기차";
    public static final String FIXTURE_ABSENT_KEYWORD = "없는단어";
    public static final String FIXTURE_ANALYZED_TOKEN = "도서";
    public static final String FIXTURE_HTML_BODY = "<p class=\"fixture-editor\">도<b>서</b>관에서 &amp; 지도를 펼쳤다.</p><div>기차<br>여행</div>";
    public static final String FIXTURE_TEXT_BODY = "도서관에서 & 지도를 펼쳤다. 기차 여행";
    public static final String FIXTURE_HTML_REFLECTION = "<p data-fixture=\"fixture-reflection\">하늘 &lt;code&gt; 다리</p>";
    public static final String FIXTURE_TEXT_REFLECTION = "하늘 <code> 다리";
    public final DriverManagerDataSource dataSource = new DriverManagerDataSource(
            "jdbc:h2:mem:journal_search_" + UUID.randomUUID() + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1", "sa", "");
    public final JdbcTemplate jdbc = new JdbcTemplate(dataSource);
    public final DataSourceTransactionManager transactionManager = new DataSourceTransactionManager(dataSource);
    public final TransactionTemplate transaction = new TransactionTemplate(transactionManager);

    /** 운영 migration의 테이블 정의와 테스트 전용 원본 테이블을 만든다. */
    public JournalSearchTestDatabase() {
        new ResourceDatabasePopulator(new ClassPathResource(
                "schema/migration/mariadb/V0.30.18__create_journal_search_outbox.sql")).execute(dataSource);
        jdbc.execute("CREATE TABLE journal_day(id INT PRIMARY KEY, deleted_at TIMESTAMP)");
        jdbc.execute("CREATE TABLE journal_chapter(id INT PRIMARY KEY, journal_day_id INT, deleted_at TIMESTAMP)");
        jdbc.execute("CREATE TABLE journal_entry(id INT PRIMARY KEY, created_by VARCHAR(20), content_type VARCHAR(32), journal_chapter_id INT, title VARCHAR(200), content LONGTEXT, deleted_at TIMESTAMP, sort_order INT DEFAULT 1)");
        jdbc.execute("CREATE TABLE journal_reflection(id INT PRIMARY KEY, created_by VARCHAR(20), ref_id INT, ref_content_type VARCHAR(50), content LONGTEXT, sort_order INT, deleted_at TIMESTAMP)");
    }

    /** 소유자·일자·챕터가 확인되는 가상 일기를 생성한다. */
    public void insertEntry() {
        jdbc.update("INSERT INTO journal_day VALUES(1,NULL)");
        jdbc.update("INSERT INTO journal_chapter VALUES(11,1,NULL)");
        jdbc.update("INSERT INTO journal_entry(id,created_by,content_type,journal_chapter_id,title,content) VALUES(?,?,?,?,?,?)", FIXTURE_ENTRY_ID,
                FIXTURE_OWNER, "JOURNAL_DIARY", 11, FIXTURE_TITLE, FIXTURE_BODY);
    }
}
