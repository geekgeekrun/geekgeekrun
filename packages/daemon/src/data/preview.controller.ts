import { Controller, Get, Query } from '@nestjs/common'
import { getDataSource } from './data-source.js'
import { getPreviewJobSnapshotRows } from './preview-job-snapshot.service.js'

@Controller('api/preview')
export class PreviewController {
  @Get('job-snapshots')
  async jobSnapshots(@Query('limit') limit?: string) {
    return {
      rows: await getPreviewJobSnapshotRows(await getDataSource(), Number(limit) || 500)
    }
  }
}
