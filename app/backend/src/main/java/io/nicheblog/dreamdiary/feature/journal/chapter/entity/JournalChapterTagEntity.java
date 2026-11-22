package io.nicheblog.dreamdiary.feature.journal.chapter.entity;

import io.nicheblog.dreamdiary.feature.attachable.tag.entity.TagCategoryEntity;
import io.nicheblog.dreamdiary.global.intrfc.entity.BaseCrudEntity;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import lombok.Setter;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.*;

import javax.persistence.*;
import javax.persistence.Entity;
import javax.persistence.Table;
import java.util.List;

/**
 * JournalChapterTagEntity
 * <pre>
 *  저널 챕터 태그 Entity.
 * </pre>
 *
 * @author nichefish
 */
@Entity
@Table(name = "tag")
@Getter
@Setter
@SuperBuilder(toBuilder = true)
@RequiredArgsConstructor
@AllArgsConstructor
@Where(clause = "deleted_at IS NULL")
@SQLDelete(sql = "UPDATE tag SET deleted_at = NOW() WHERE id = ?")
public class JournalChapterTagEntity
        extends BaseCrudEntity {

    /** 태그 ID. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id")
    @Comment("태그 ID")
    private Integer id;

    /** 태그 카테고리 */
    @Transient
    private String ctgr;

    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "tag_category_id", referencedColumnName = "id", insertable = false, updatable = false)
    @Fetch(FetchMode.SELECT)
    @NotFound(action = NotFoundAction.IGNORE)
    private TagCategoryEntity tagCategory;

    /** 태그 이름 */
    @Column(name = "name")
    @Comment("태그 이름")
    private String name;

    /** 저널 챕터 태그 */
    @OneToMany(mappedBy = "tag", fetch = FetchType.LAZY)
    @Fetch(FetchMode.SUBSELECT)
    @BatchSize(size = 10)
    @NotFound(action = NotFoundAction.IGNORE)
    private List<JournalChapterTagContentEntity> journalChapterTagList;

    public String getCtgr() {
        if (this.tagCategory != null && this.tagCategory.getName() != null) {
            return this.tagCategory.getName();
        }
        return this.ctgr == null ? "" : this.ctgr;
    }

}

