import {test, expect} from '@playwright/test';

test('Christmas songs stay out of the library until Christmas mode is on, and selected songs move in bulk', async ({page}) => {
  const songs=[
    {id:'1',song_id:'1',revision:'a',metadata_revision:0,source_only:false,title:'Blue Moon',artist:'Elvis',favorite:false,tags:['Jazz'],notes:''},
    {id:'2',song_id:'2',revision:'a',metadata_revision:0,source_only:false,title:'Silent Night',artist:'Traditional',favorite:false,tags:['Christmas'],notes:''},
    {id:'3',song_id:'3',revision:'a',metadata_revision:0,source_only:false,title:'Jingle Bells',artist:'Traditional',favorite:true,tags:[],notes:'Fast'},
    {id:'4',song_id:'4',revision:'a',metadata_revision:0,source_only:false,title:'Deck the Halls',artist:'Traditional',favorite:false,tags:[],notes:''},
  ];
  const patches:{id:string;body:Record<string,unknown>}[]=[];
  await page.route('**/api/library?*', route => route.fulfill({json:songs}));
  await page.route('**/api/arrangements/*/metadata', route => {
    const id=new URL(route.request().url()).pathname.split('/')[3];
    const body=route.request().postDataJSON() as {revision:number;favorite:boolean;tags:string[];notes:string};
    patches.push({id,body});
    const song=songs.find(item=>item.id===id)!;
    Object.assign(song,{tags:body.tags,metadata_revision:body.revision+1});
    return route.fulfill({json:{revision:body.revision+1,favorite:body.favorite,tags:body.tags,notes:body.notes,deleted:false,last_played:null}});
  });
  await page.goto('/');
  const titles=page.locator('.library-table tbody th a');
  await expect(titles).toHaveText(['Blue Moon','Deck the Halls','Jingle Bells']);

  await page.getByLabel('Select Jingle Bells').check();
  await page.getByLabel('Select Deck the Halls').check();
  await page.getByRole('button',{name:'Move to Christmas songs'}).click();
  await expect(page.getByRole('status')).toHaveText('2 songs moved to Christmas songs.');
  await expect(titles).toHaveText(['Blue Moon']);
  expect(patches.find(item=>item.id==='3')?.body).toEqual({revision:0,favorite:true,tags:['christmas'],notes:'Fast'});

  const toggle=page.getByRole('button',{name:'Christmas songs',exact:true});
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('heading',{name:'Christmas songs'})).toBeVisible();
  await expect(titles).toHaveText(['Deck the Halls','Jingle Bells','Silent Night']);

  await page.reload();
  await expect(titles).toHaveText(['Deck the Halls','Jingle Bells','Silent Night']);
  await page.getByLabel('Select Silent Night').check();
  await page.getByRole('button',{name:'Remove from Christmas songs'}).click();
  await expect(page.getByRole('status')).toHaveText('1 song removed from Christmas songs.');
  expect(patches.at(-1)?.body.tags).toEqual([]);
  await expect(titles).toHaveText(['Deck the Halls','Jingle Bells']);

  await page.getByRole('button',{name:'Christmas songs',exact:true}).click();
  await expect(titles).toHaveText(['Blue Moon','Silent Night']);
});

test('selecting all shown songs respects the search', async ({page}) => {
  await page.route('**/api/library?*', route => {
    const q=new URL(route.request().url()).searchParams.get('q') ?? '';
    const songs=[
      {id:'1',song_id:'1',revision:'a',metadata_revision:0,source_only:false,title:'Winter Wonderland',artist:'',favorite:false,tags:[],notes:''},
      {id:'2',song_id:'2',revision:'a',metadata_revision:0,source_only:false,title:'Yesterday',artist:'',favorite:false,tags:[],notes:''},
    ];
    return route.fulfill({json:songs.filter(song=>song.title.toLowerCase().includes(q.toLowerCase()))});
  });
  await page.goto('/');
  await page.getByLabel('Search').fill('winter');
  await expect(page.locator('.library-table tbody th a')).toHaveText(['Winter Wonderland']);
  await page.getByLabel('Select all shown songs').check();
  await expect(page.getByText('1 selected')).toBeVisible();
});
